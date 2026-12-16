import { coseno } from '../gemini';
import {
  alcanceDe,
  type Env,
  GEN_LOTE_MAX,
  GEN_LOTE_MIN,
  GEN_MAX_AREAS,
  GEN_MAX_COBERTURA,
  GEN_MAX_CONTEXTO_LOTE,
  GEN_MAX_EMBED_EXISTENTES,
  GEN_MAX_EMBED_NUEVOS,
  GEN_MAX_EXISTENTES_AREA,
  GEN_MAX_GENERADOS,
  GEN_MAX_LLAMADAS_JOB,
  GEN_MAX_RESUMEN,
  GEN_MAX_RESUMEN_CONTEXTO,
  HttpError,
  listaTextos,
  MAX_AREAS,
  MAX_COBERTURA,
  MAX_PDF_BASE64,
  MAX_POR_AREA,
  MAX_TOTAL,
  meaningfulText,
  opcionesRedaccion,
  optionalText,
  requiredText,
  TOKENS_LOTE,
  UMBRAL_COSENO,
} from '../http';
import { marcarEstadoKey, registrarConsumoKey, type KeyDescifrada } from '../keys';
import {
  buildAreaPrompt,
  buildCoberturaPrompt,
  buildExtraerTextoPrompt,
  buildGenAreaPrompt,
  buildGenCoberturaPrompt,
  buildGenPlanPrompt,
  buildPlanPrompt,
  buildSinglePrompt,
  CORRECCION_PLANTILLA,
  CORRECCION_TITULOS,
  esquemaCobertura,
  esquemaListaRequerimientos,
  esquemaLoteArea,
  ESQUEMA_PLAN,
  esquemaUnico,
  interpretarCobertura,
  interpretarGeneracion,
  interpretarGeneracionMasiva,
  interpretarLoteArea,
  interpretarPlan,
  interpretarPlanGeneracion,
  pareceTitulo,
  patronEfectivo,
  quitarCopias,
  tieneRestosDePlantilla,
  TEMPERATURA_ESTRICTEZ,
  type AIRequirement,
  type AlcanceGeneracion,
  type Estrictez,
  type RequerimientoIterativo,
} from '../prompts';
import {
  ejecutarConProveedor,
  obtenerAdaptador,
  ProviderApiError,
  type OpcionesLlamadaProveedor,
  type RateLimitProveedor,
} from '../providers';
import { borrarJob, consumirLlamadaJob, crearJob, marcarJobConResultado } from '../quota';

// ---------------------------------------------------------------------------
// Contexto de ejecución y traducción de errores por proveedor
// ---------------------------------------------------------------------------

export interface ContextoIA {
  env: Env;
  uid: string;
  key: KeyDescifrada;
  tipo: string;
  tokensPeticion: number;
  tokensHoy: number;
  rateLimit?: RateLimitProveedor;
}

export type Executor = (ia: ContextoIA) => Promise<unknown>;
export type Handler = (body: Record<string, unknown>) => Executor;
export type TipoJob = 'ninguno' | 'plan' | 'job';

export interface Ruta {
  handler: Handler;
  job: TipoJob;
  generaResultado?: boolean;
}

async function traducirErrorProveedor(
  err: unknown,
  db: D1Database,
  key: KeyDescifrada
): Promise<never> {
  if (err instanceof ProviderApiError) {
    if (err.kind === 'KEY_INVALID') {
      await marcarEstadoKey(db, key.id, 'invalid', err.message).catch(() => {});
      throw new HttpError(400, 'KEY_INVALID', `[${key.nombre}] ${err.message}`);
    }
    if (err.kind === 'KEY_QUOTA_EXCEEDED') {
      await marcarEstadoKey(db, key.id, 'quota_exceeded', err.message).catch(() => {});
      throw new HttpError(429, 'KEY_QUOTA_EXCEEDED', `[${key.nombre}] ${err.message}`);
    }
    if (err.kind === 'KEY_RATE_LIMITED') {
      await marcarEstadoKey(db, key.id, 'rate_limited', err.message).catch(() => {});
      throw new HttpError(
        429,
        'KEY_RATE_LIMITED',
        `[${key.nombre}] ${err.message}`,
        err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {}
      );
    }
    if (err.kind === 'MODEL_NOT_FOUND') {
      throw new HttpError(400, 'MODEL_NOT_FOUND', `[${key.nombre}] ${err.message}`);
    }
    if (err.kind === 'INVALID_REQUEST') {
      throw new HttpError(400, 'INVALID_INPUT', err.message);
    }
    throw new HttpError(502, 'UNAVAILABLE', `[${key.nombre}] ${err.message}`);
  }
  console.error('Error llamando a proveedor IA:', err instanceof Error ? err.message : err);
  throw new HttpError(502, 'UNAVAILABLE', 'El servicio de IA no está disponible en este momento.');
}

async function runModel(
  prompt: string,
  ia: ContextoIA,
  options: OpcionesLlamadaProveedor = {}
): Promise<string> {
  const { env, key } = ia;
  try {
    return await ejecutarConProveedor(
      key.proveedor,
      key.apiKey,
      key.modelo,
      prompt,
      options,
      async (respuesta) => {
        ia.tokensPeticion += respuesta.uso.total;
        if (respuesta.rateLimit) ia.rateLimit = respuesta.rateLimit;
        console.log(
          JSON.stringify({
            evento: 'ia_uso',
            proveedor: key.proveedor,
            modelo: key.modelo,
            tipo: ia.tipo,
            uid: ia.uid,
            keyId: key.id,
            ...respuesta.uso,
          })
        );
        ia.tokensHoy = await registrarConsumoKey(env.DB, key.id, respuesta.uso, respuesta.rateLimit);
      }
    );
  } catch (err) {
    return traducirErrorProveedor(err, env.DB, key);
  }
}

// ---------------------------------------------------------------------------
// Handlers individuales y masivos
// ---------------------------------------------------------------------------

const handleGenerateSingle: Handler = (body) => {
  const userPrompt = meaningfulText(body.userPrompt, 'userPrompt');
  const opciones = opcionesRedaccion(body);

  const pattern = patronEfectivo(opciones);

  return async (ia) => {
    const prompt = buildSinglePrompt(userPrompt, opciones);
    const llamada = {
      temperature: TEMPERATURA_ESTRICTEZ[opciones.estrictez],
      responseSchema: esquemaUnico(opciones),
    };
    let resultado = interpretarGeneracion(await runModel(prompt, ia, llamada), pattern);
    // DF-0008: si quedaron marcadores o idiomas mezclados, se pide una vez más con la corrección.
    if (resultado?.name && tieneRestosDePlantilla(resultado.name)) {
      const otra = interpretarGeneracion(await runModel(prompt + CORRECCION_PLANTILLA, ia, llamada), pattern);
      if (otra?.name && !tieneRestosDePlantilla(otra.name)) resultado = otra;
    }
    return resultado;
  };
};

const claveDuplicado = (texto: string) =>
  texto.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const handleGenerateBulk: Handler = (body) => {
  const userPrompt = meaningfulText(body.userPrompt, 'userPrompt');
  const opciones = opcionesRedaccion(body);
  const temperature = TEMPERATURA_ESTRICTEZ[opciones.estrictez];

  const pattern = patronEfectivo(opciones);

  return async (ia) => {
    const plan = interpretarPlan(
      await runModel(buildPlanPrompt(userPrompt, opciones, MAX_AREAS, MAX_POR_AREA), ia, { temperature }),
      MAX_AREAS,
      MAX_POR_AREA
    );
    if (!plan.valido) return { valido: false, motivo: plan.motivo, areas: [], requerimientos: [] };
    // DF-0010: todos los lotes nombran igual al sistema y a sus actores.
    const opcionesLotes = plan.terminos ? { ...opciones, terminos: plan.terminos } : opciones;

    const vistos = new Set<string>();
    const requerimientos: Array<AIRequirement & { area?: string }> = [];
    const agregar = (lista: AIRequirement[], area?: string) => {
      for (const r of lista) {
        const clave = claveDuplicado(r.name);
        if (!clave || vistos.has(clave) || requerimientos.length >= MAX_TOTAL) continue;
        vistos.add(clave);
        requerimientos.push({ ...r, area });
      }
    };

    const porArea = await Promise.all(
      plan.areas.map(async (area) => {
        try {
          const otras = plan.areas.filter((a) => a !== area).map((a) => a.nombre);
          const prompt = buildAreaPrompt(userPrompt, area, otras, opcionesLotes);
          const llamada = { temperature, responseSchema: esquemaListaRequerimientos(opcionesLotes) };
          let lista = interpretarGeneracionMasiva(await runModel(prompt, ia, llamada), pattern);
          if (lista.some((r) => tieneRestosDePlantilla(r.name))) {
            const otra = interpretarGeneracionMasiva(await runModel(prompt + CORRECCION_PLANTILLA, ia, llamada), pattern);
            if (otra.length > 0) lista = otra;
          }
          return lista.filter((r) => !tieneRestosDePlantilla(r.name));
        } catch (err) {
          if (err instanceof HttpError && ['KEY_INVALID', 'KEY_QUOTA_EXCEEDED'].includes(err.code)) {
            throw err;
          }
          return [];
        }
      })
    );
    porArea.forEach((lista, i) => agregar(lista, plan.areas[i].nombre));

    if (requerimientos.length === 0) {
      return {
        valido: false,
        motivo: 'La IA no encontró requerimientos que respalden el pedido. Detállalo más o agrega contexto al proyecto.',
        areas: plan.areas,
        requerimientos: [],
      };
    }

    if (requerimientos.length < MAX_TOTAL) {
      try {
        const faltantes = Math.min(MAX_COBERTURA, MAX_TOTAL - requerimientos.length);
        const text = await runModel(
          buildCoberturaPrompt(userPrompt, requerimientos.map((r) => r.name), opcionesLotes, faltantes),
          ia,
          { temperature, responseSchema: esquemaListaRequerimientos(opcionesLotes) }
        );
        agregar(
          interpretarGeneracionMasiva(text, pattern)
            .filter((r) => !tieneRestosDePlantilla(r.name))
            .slice(0, faltantes),
          'Cobertura adicional'
        );
      } catch (err) {
        if (err instanceof HttpError && ['KEY_INVALID', 'KEY_QUOTA_EXCEEDED'].includes(err.code)) {
          throw err;
        }
      }
    }

    return { valido: true, motivo: '', areas: plan.areas, requerimientos, ...(plan.terminos ? { terminos: plan.terminos } : {}) };
  };
};

// ---------------------------------------------------------------------------
// Generación iterativa
// ---------------------------------------------------------------------------

const fuenteDe = (...partes: Array<string | undefined>) => partes.filter(Boolean).join('\n');
const temperaturaIterativa = (estrictez: Estrictez) =>
  Math.min(TEMPERATURA_ESTRICTEZ[estrictez], 0.3);
const PROPORCION_TITULOS_REINTENTO = 0.25;

async function pedirSinTitulos<T extends { requerimientos: RequerimientoIterativo[] }>(
  prompt: string,
  ia: ContextoIA,
  options: OpcionesLlamadaProveedor,
  interpretar: (text: string) => T,
  pattern?: string
): Promise<T> {
  let resultado = interpretar(await runModel(prompt, ia, options));
  const titulos = resultado.requerimientos.filter((r) => pareceTitulo(r.name, pattern)).length;
  // DF-0008: un solo enunciado con restos de la plantilla ya amerita pedir la corrección.
  const conRestos = resultado.requerimientos.filter((r) => tieneRestosDePlantilla(r.name)).length;
  const muchosTitulos =
    resultado.requerimientos.length > 0 &&
    titulos / resultado.requerimientos.length >= PROPORCION_TITULOS_REINTENTO;
  if (muchosTitulos || conRestos > 0) {
    const correccion = `${muchosTitulos ? CORRECCION_TITULOS : ''}${conRestos > 0 ? CORRECCION_PLANTILLA : ''}`;
    const otra = interpretar(await runModel(prompt + correccion, ia, options));
    if (otra.requerimientos.length > 0) resultado = otra;
  }
  return {
    ...resultado,
    requerimientos: resultado.requerimientos.filter(
      (r) => !pareceTitulo(r.name, pattern) && !tieneRestosDePlantilla(r.name)
    ),
  };
}

const handleGenerationPlan: Handler = (body) => {
  const userPrompt = meaningfulText(body.userPrompt, 'userPrompt');
  const alcance = alcanceDe(body.alcance, true);
  const existentes = optionalText(body.existentes, 'existentes', GEN_MAX_RESUMEN);
  const opciones = opcionesRedaccion(body);
  const pedirResumen = body.pedir_resumen === true;

  return async (ia) => {
    const text = await runModel(
      buildGenPlanPrompt(userPrompt, alcance, existentes, opciones, GEN_MAX_AREAS, pedirResumen),
      ia,
      {
        temperature: temperaturaIterativa(opciones.estrictez),
        responseSchema: ESQUEMA_PLAN,
      }
    );
    return interpretarPlanGeneracion(text, alcance, opciones.estrictez, GEN_MAX_AREAS);
  };
};

const handleGenerationArea: Handler = (body) => {
  const userPrompt = requiredText(body.userPrompt, 'userPrompt');
  const alcance = alcanceDe(body.alcance, false) as AlcanceGeneracion;
  const areaBody = (
    body.area && typeof body.area === 'object' ? body.area : {}
  ) as Record<string, unknown>;
  const nombre = optionalText(areaBody.nombre, 'area.nombre', 120);
  if (!nombre) throw new HttpError(400, 'INVALID_INPUT', 'Falta el nombre del área.');
  const area = { nombre, enfoque: optionalText(areaBody.enfoque, 'area.enfoque', 300) ?? '' };
  const lote = Math.min(GEN_LOTE_MAX, Math.max(GEN_LOTE_MIN, Math.round(Number(body.lote) || 20)));
  const entrada = {
    userPrompt,
    alcance,
    area,
    otrasAreas: listaTextos(body.otras_areas, 'otras_areas', GEN_MAX_AREAS + 10, 120),
    existentesArea: listaTextos(body.existentes_area, 'existentes_area', GEN_MAX_EXISTENTES_AREA),
    existentesResto: optionalText(body.existentes_resto, 'existentes_resto', GEN_MAX_RESUMEN),
    generados: listaTextos(body.generados, 'generados', GEN_MAX_GENERADOS),
    pendiente: listaTextos(body.pendiente, 'pendiente', 40, 200),
    lote,
    resumenContexto: optionalText(body.resumen_contexto, 'resumen_contexto', GEN_MAX_RESUMEN_CONTEXTO),
  };
  const opciones = opcionesRedaccion(body);
  if (opciones.contexto && opciones.contexto.length > GEN_MAX_CONTEXTO_LOTE) {
    opciones.contexto = `${opciones.contexto.slice(0, GEN_MAX_CONTEXTO_LOTE)}\n[El contexto se recortó por su tamaño.]`;
  }

  return async (ia) => {
    const resultado = await pedirSinTitulos(
      buildGenAreaPrompt(entrada, opciones),
      ia,
      {
        temperature: temperaturaIterativa(opciones.estrictez),
        responseSchema: esquemaLoteArea(opciones),
        maxOutputTokens: TOKENS_LOTE,
      },
      (text) =>
        interpretarLoteArea(
          text,
          opciones,
          fuenteDe(userPrompt, entrada.resumenContexto, opciones.contexto, area.enfoque),
          lote
        ),
      patronEfectivo(opciones)
    );
    const conocidos = [
      ...entrada.existentesArea,
      ...entrada.generados,
      ...(entrada.existentesResto ?? '').split(/\r?\n/),
    ];
    return { ...resultado, requerimientos: quitarCopias(resultado.requerimientos, conocidos) };
  };
};

const handleGenerationCobertura: Handler = (body) => {
  const userPrompt = requiredText(body.userPrompt, 'userPrompt');
  const alcance = alcanceDe(body.alcance, false) as AlcanceGeneracion;
  const areas = listaTextos(body.areas, 'areas', GEN_MAX_AREAS + 10, 120);
  const maximo = Math.min(
    GEN_MAX_COBERTURA,
    Math.max(1, Math.round(Number(body.maximo) || GEN_MAX_COBERTURA))
  );
  const entrada = {
    userPrompt,
    alcance,
    areas,
    generados: listaTextos(body.generados, 'generados', GEN_MAX_GENERADOS),
    existentes: optionalText(body.existentes, 'existentes', GEN_MAX_RESUMEN),
    maximo,
  };
  const opciones = opcionesRedaccion(body);

  return async (ia) => {
    const { requerimientos: faltantes } = await pedirSinTitulos(
      buildGenCoberturaPrompt(entrada, opciones),
      ia,
      {
        temperature: temperaturaIterativa(opciones.estrictez),
        responseSchema: esquemaCobertura(opciones),
        maxOutputTokens: TOKENS_LOTE,
      },
      (text) => ({
        requerimientos: interpretarCobertura(
          text,
          opciones,
          fuenteDe(userPrompt, opciones.contexto),
          areas,
          maximo
        ),
      }),
      patronEfectivo(opciones)
    );
    return {
      requerimientos: quitarCopias(faltantes, [
        ...entrada.generados,
        ...(entrada.existentes ?? '').split(/\r?\n/),
      ]),
    };
  };
};

const handleGenerationEmbed: Handler = (body) => {
  const nuevos = listaTextos(body.nuevos, 'nuevos', GEN_MAX_EMBED_NUEVOS);
  const existentesBody = Array.isArray(body.existentes) ? body.existentes : [];
  if (existentesBody.length > GEN_MAX_EMBED_EXISTENTES) {
    throw new HttpError(
      400,
      'INVALID_INPUT',
      `Puedes comparar con hasta ${GEN_MAX_EMBED_EXISTENTES} requerimientos existentes.`
    );
  }
  const existentes = existentesBody
    .map((e) => (e && typeof e === 'object' ? (e as Record<string, unknown>) : {}))
    .map((e) => ({
      etiqueta: optionalText(e.etiqueta, 'existentes.etiqueta', 40),
      texto: optionalText(e.texto, 'existentes.texto', 700),
    }))
    .filter((e): e is { etiqueta: string; texto: string } => !!e.etiqueta && !!e.texto);

  return async (ia) => {
    if (nuevos.length === 0) return { duplicados: [] };
    const adaptador = obtenerAdaptador(ia.key.proveedor);
    if (!adaptador.soportaEmbeddings || !adaptador.embedir) {
      // Proveedores sin API propia de embeddings (p. ej. Anthropic) conservan el filtro léxico del cliente.
      return { duplicados: [] };
    }
    let vectores: number[][];
    try {
      vectores = await adaptador.embedir(
        [...existentes.map((e) => e.texto), ...nuevos],
        ia.key.apiKey
      );
    } catch (err) {
      return traducirErrorProveedor(err, ia.env.DB, ia.key);
    }
    const vExistentes = vectores.slice(0, existentes.length);
    const vNuevos = vectores.slice(existentes.length);

    const duplicados: Array<{ indice: number; etiqueta: string; similitud: number }> = [];
    vNuevos.forEach((v, i) => {
      let mejor = { etiqueta: '', similitud: 0 };
      vExistentes.forEach((w, j) => {
        const s = coseno(v, w);
        if (s > mejor.similitud) mejor = { etiqueta: existentes[j].etiqueta, similitud: s };
      });
      for (let j = 0; j < i; j++) {
        const s = coseno(v, vNuevos[j]);
        if (s > mejor.similitud) mejor = { etiqueta: `#${j}`, similitud: s };
      }
      if (mejor.similitud >= UMBRAL_COSENO) {
        duplicados.push({
          indice: i,
          ...mejor,
          similitud: Math.round(mejor.similitud * 1000) / 1000,
        });
      }
    });
    return { duplicados };
  };
};

const handleExtractText: Handler = (body) => {
  if (body.mimeType !== 'application/pdf') {
    throw new HttpError(400, 'INVALID_INPUT', 'Solo se puede extraer texto de archivos PDF.');
  }
  const data = body.data;
  if (
    typeof data !== 'string' ||
    data.length === 0 ||
    !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 1000))
  ) {
    throw new HttpError(400, 'INVALID_INPUT', 'El archivo debe enviarse en base64.');
  }
  if (data.length > MAX_PDF_BASE64) {
    throw new HttpError(400, 'INVALID_INPUT', 'El PDF es demasiado grande para extraer su texto.');
  }

  return async (ia) => {
    const texto = await runModel(buildExtraerTextoPrompt(), ia, {
      temperature: 0,
      responseMimeType: 'text/plain',
      inlineData: { mimeType: 'application/pdf', data },
    });
    return { texto: texto.trim() };
  };
};

export const ROUTES: Record<string, Ruta> = {
  '/generate-single': { handler: handleGenerateSingle, job: 'ninguno' },
  '/generate-bulk': { handler: handleGenerateBulk, job: 'ninguno' },
  '/extract-text': { handler: handleExtractText, job: 'ninguno' },
  '/generation/plan': { handler: handleGenerationPlan, job: 'plan' },
  '/generation/area': { handler: handleGenerationArea, job: 'job', generaResultado: true },
  '/generation/cobertura': { handler: handleGenerationCobertura, job: 'job' },
  '/generation/embed': { handler: handleGenerationEmbed, job: 'job' },
};

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function ejecutarConJob(
  tipoJob: TipoJob,
  execute: Executor,
  body: Record<string, unknown>,
  uid: string,
  ia: ContextoIA,
  generaResultado = false
): Promise<unknown> {
  const { env } = ia;
  if (tipoJob === 'ninguno') {
    return execute(ia);
  }

  if (tipoJob === 'plan') {
    const jobId = await crearJob(env.DB, uid);
    if (!jobId) {
      throw new HttpError(500, 'INTERNAL', 'No se pudo iniciar el trabajo de generación.');
    }
    try {
      const result = (await execute(ia)) as { valido?: boolean };
      if (result?.valido === false) {
        await borrarJob(env.DB, jobId, uid);
        return result;
      }
      return { ...result, job_id: jobId, llamadas_restantes: GEN_MAX_LLAMADAS_JOB - 1 };
    } catch (err) {
      await borrarJob(env.DB, jobId, uid).catch(() => {});
      throw err;
    }
  }

  const jobId = body.job_id;
  if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Falta el identificador de la generación (job_id).');
  }
  const job = await consumirLlamadaJob(env.DB, jobId, uid, GEN_MAX_LLAMADAS_JOB);
  if (!job.ok) {
    throw job.motivo === 'AGOTADO'
      ? new HttpError(
          429,
          'JOB_LIMIT',
          `Esta generación ya usó sus ${GEN_MAX_LLAMADAS_JOB} llamadas a la IA por seguridad. Revisa lo generado o inicia otra.`
        )
      : new HttpError(403, 'JOB_INVALID', 'La generación caducó o no es tuya. Iníciala de nuevo.');
  }
  const result = (await execute(ia)) as Record<string, unknown>;
  if (generaResultado) await marcarJobConResultado(env.DB, jobId);
  return { ...result, llamadas_restantes: GEN_MAX_LLAMADAS_JOB - job.llamadas };
}
