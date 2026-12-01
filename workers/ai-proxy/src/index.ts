import { getBearerToken, verifyFirebaseToken } from './auth';
import { CryptoConfigError } from './crypto';
import { coseno } from './gemini';
import {
  actualizarKeyUsuario,
  crearKeyUsuario,
  eliminarKeyUsuario,
  KeyRepoError,
  listarKeysUsuario,
  marcarEstadoKey,
  probarKeyUsuario,
  registrarConsumoKey,
  resolverKeyParaEjecucion,
  type KeyDescifrada,
} from './keys';
import {
  buildAreaPrompt,
  buildAuditPrompt,
  buildCoberturaPrompt,
  buildEvaluatePrompt,
  buildExtraerTextoPrompt,
  buildGenAreaPrompt,
  buildGenCoberturaPrompt,
  buildGenPlanPrompt,
  buildPlanPrompt,
  buildSinglePrompt,
  CORRECCION_TITULOS,
  entradaSinSentido,
  ESQUEMA_AUDITORIA,
  esquemaCobertura,
  esquemaListaRequerimientos,
  esquemaLoteArea,
  ESQUEMA_PLAN,
  esquemaUnico,
  ESTRICTEZ_POR_DEFECTO,
  interpretarAuditoria,
  interpretarCobertura,
  interpretarEvaluacion,
  interpretarGeneracion,
  interpretarGeneracionMasiva,
  interpretarLoteArea,
  interpretarPlan,
  interpretarPlanGeneracion,
  pareceTitulo,
  quitarCopias,
  type RequerimientoAuditable,
  TEMPERATURA_ESTRICTEZ,
  type AIRequirement,
  type AlcanceGeneracion,
  type Estrictez,
  type OpcionesRedaccion,
  type RequerimientoIterativo,
} from './prompts';
import {
  CATALOGO_PROVEEDORES,
  ejecutarConProveedor,
  obtenerAdaptador,
  ProviderApiError,
  type OpcionesLlamadaProveedor,
  type RateLimitProveedor,
} from './providers';
import { borrarJob, consumirLlamadaJob, crearJob, marcarJobConResultado } from './quota';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  // Secreto maestro para cifrar las API keys de los usuarios (wrangler secret put API_KEYS_SECRET)
  API_KEYS_SECRET: string;
  // Variables (wrangler.jsonc)
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string; // separadas por comas
  REQUIRE_EMAIL_VERIFIED: string; // "true" | "false"
  // Bindings
  USER_LIMITER: RateLimiter;
  DB: D1Database;
}

// Límites de tamaño de entrada para evitar prompts gigantes.
const MAX_TEXT = 2000;
const MAX_PATTERN = 1000;
const MAX_TIPO = 100;
const MAX_EJEMPLOS = 3;
const MAX_EJEMPLO = 1500;
const MAX_CONTEXTO = 300_000;
// Generación masiva rápida
const MAX_AREAS = 8;
const MAX_POR_AREA = 12;
const MAX_COBERTURA = 10;
const MAX_TOTAL = 60;
// PDF de hasta 15 MB (~20 MB en base64)
const MAX_PDF_BASE64 = 20_000_000;
// Generación iterativa: tope de seguridad por corrida para evitar bucles infinitos sobre la API del usuario
const GEN_MAX_AREAS = 20;
const GEN_LOTE_MIN = 15;
const GEN_LOTE_MAX = 25;
const GEN_MAX_COBERTURA = 20;
const GEN_MAX_LLAMADAS_JOB = 60;
const GEN_MAX_LINEA = 700;
const GEN_MAX_GENERADOS = 800;
const GEN_MAX_EXISTENTES_AREA = 300;
const GEN_MAX_RESUMEN = 60_000;
const TOKENS_LOTE = 16_384;
const GEN_MAX_EMBED_NUEVOS = 400;
const GEN_MAX_EMBED_EXISTENTES = 600;
const UMBRAL_COSENO = 0.95;
const GEN_MAX_RESUMEN_CONTEXTO = 8_000;
const GEN_MAX_CONTEXTO_LOTE = 40_000;

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public headers: Record<string, string> = {}
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

function allowedOrigins(env: Env): string[] {
  return env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Expose-Headers': 'Retry-After',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

// ---------------------------------------------------------------------------
// Validación de entrada
// ---------------------------------------------------------------------------

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" es obligatorio.`);
  }
  if (value.length > MAX_TEXT) {
    throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" supera ${MAX_TEXT} caracteres.`);
  }
  return value;
}

function meaningfulText(value: unknown, field: string): string {
  const text = requiredText(value, field);
  const motivo = entradaSinSentido(text);
  if (motivo) throw new HttpError(400, 'INVALID_INPUT', motivo);
  return text;
}

function optionalPattern(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_INPUT', 'El patrón debe ser texto.');
  if (value.length > MAX_PATTERN) {
    throw new HttpError(400, 'INVALID_INPUT', `El patrón supera ${MAX_PATTERN} caracteres.`);
  }
  return value;
}

function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" debe ser texto.`);
  if (value.length > max) throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" supera ${max} caracteres.`);
  return value.trim() || undefined;
}

function estrictezDe(value: unknown): Estrictez {
  if (value === undefined || value === null) return ESTRICTEZ_POR_DEFECTO;
  if (value !== 1 && value !== 2 && value !== 3 && value !== 4) {
    throw new HttpError(400, 'INVALID_INPUT', 'La estrictez debe ser un entero entre 1 y 4.');
  }
  return value;
}

function ejemplosDe(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_EJEMPLOS) {
    throw new HttpError(400, 'INVALID_INPUT', `Puedes dar hasta ${MAX_EJEMPLOS} ejemplos.`);
  }
  return value
    .map((e) => optionalText(e, 'ejemplos', MAX_EJEMPLO))
    .filter((e): e is string => !!e);
}

function listaTextos(value: unknown, field: string, maxItems: number, maxLen = GEN_MAX_LINEA): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" debe ser una lista de hasta ${maxItems} textos.`);
  }
  return value
    .map((v) => optionalText(v, field, maxLen))
    .filter((v): v is string => !!v);
}

function alcanceDe(value: unknown, admiteAuto: boolean): AlcanceGeneracion | 'auto' {
  if (value === 'sistema' || value === 'modulo') return value;
  if (admiteAuto && (value === undefined || value === null || value === 'auto')) return 'auto';
  throw new HttpError(400, 'INVALID_INPUT', 'El alcance debe ser "sistema" o "modulo".');
}

function opcionesRedaccion(body: Record<string, unknown>): OpcionesRedaccion {
  return {
    pattern: optionalPattern(body.pattern),
    tipo: optionalText(body.tipo, 'tipo', MAX_TIPO),
    estrictez: estrictezDe(body.estrictez),
    ejemplos: ejemplosDe(body.ejemplos),
    contexto: optionalText(body.contexto, 'contexto', MAX_CONTEXTO),
  };
}

// ---------------------------------------------------------------------------
// Traducción de errores de proveedor a respuestas HTTP claras
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Contexto de ejecución de IA por petición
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

type Executor = (ia: ContextoIA) => Promise<unknown>;
type Handler = (body: Record<string, unknown>) => Executor;
type TipoJob = 'ninguno' | 'plan' | 'job';

const handleGenerateSingle: Handler = (body) => {
  const userPrompt = meaningfulText(body.userPrompt, 'userPrompt');
  const opciones = opcionesRedaccion(body);

  return async (ia) => {
    const text = await runModel(buildSinglePrompt(userPrompt, opciones), ia, {
      temperature: TEMPERATURA_ESTRICTEZ[opciones.estrictez],
      responseSchema: esquemaUnico(opciones.pattern),
    });
    return interpretarGeneracion(text, opciones.pattern);
  };
};

const claveDuplicado = (texto: string) =>
  texto.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const handleGenerateBulk: Handler = (body) => {
  const userPrompt = meaningfulText(body.userPrompt, 'userPrompt');
  const opciones = opcionesRedaccion(body);
  const temperature = TEMPERATURA_ESTRICTEZ[opciones.estrictez];

  return async (ia) => {
    const plan = interpretarPlan(
      await runModel(buildPlanPrompt(userPrompt, opciones, MAX_AREAS, MAX_POR_AREA), ia, { temperature }),
      MAX_AREAS,
      MAX_POR_AREA
    );
    if (!plan.valido) return { valido: false, motivo: plan.motivo, areas: [], requerimientos: [] };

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
          const text = await runModel(buildAreaPrompt(userPrompt, area, otras, opciones), ia, {
            temperature,
            responseSchema: esquemaListaRequerimientos(opciones.pattern),
          });
          return interpretarGeneracionMasiva(text, opciones.pattern);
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
          buildCoberturaPrompt(userPrompt, requerimientos.map((r) => r.name), opciones, faltantes),
          ia,
          { temperature, responseSchema: esquemaListaRequerimientos(opciones.pattern) }
        );
        agregar(
          interpretarGeneracionMasiva(text, opciones.pattern).slice(0, faltantes),
          'Cobertura adicional'
        );
      } catch (err) {
        if (err instanceof HttpError && ['KEY_INVALID', 'KEY_QUOTA_EXCEEDED'].includes(err.code)) {
          throw err;
        }
      }
    }

    return { valido: true, motivo: '', areas: plan.areas, requerimientos };
  };
};

// ---------------------------------------------------------------------------
// Generación iterativa
// ---------------------------------------------------------------------------

const fuenteDe = (...partes: Array<string | undefined>) => partes.filter(Boolean).join('\n');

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
  if (
    resultado.requerimientos.length > 0 &&
    titulos / resultado.requerimientos.length >= PROPORCION_TITULOS_REINTENTO
  ) {
    const otra = interpretar(await runModel(prompt + CORRECCION_TITULOS, ia, options));
    if (otra.requerimientos.length > 0) resultado = otra;
  }
  return {
    ...resultado,
    requerimientos: resultado.requerimientos.filter((r) => !pareceTitulo(r.name, pattern)),
  };
}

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
        responseSchema: esquemaLoteArea(opciones.pattern),
        maxOutputTokens: TOKENS_LOTE,
      },
      (text) =>
        interpretarLoteArea(
          text,
          opciones,
          fuenteDe(userPrompt, entrada.resumenContexto, opciones.contexto, area.enfoque),
          lote
        ),
      opciones.pattern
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
        responseSchema: esquemaCobertura(opciones.pattern),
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
      opciones.pattern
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
      texto: optionalText(e.texto, 'existentes.texto', GEN_MAX_LINEA),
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

const handleEvaluate: Handler = (body) => {
  const requirementText = requiredText(body.requirementText, 'requirementText');
  const pattern = optionalPattern(body.pattern);

  return async (ia) => {
    const text = await runModel(buildEvaluatePrompt(requirementText, pattern), ia);
    return interpretarEvaluacion(text);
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

interface Ruta {
  handler: Handler;
  job: TipoJob;
  generaResultado?: boolean;
}

const MAX_AUDIT_REQS = 150;
const MAX_AUDIT_CONTEXTO = 20_000;

const handleAudit: Handler = (body) => {
  if (!Array.isArray(body.requerimientos) || body.requerimientos.length === 0) {
    throw new HttpError(400, 'INVALID_INPUT', 'Envía al menos un requerimiento para auditar.');
  }

  const requerimientos: RequerimientoAuditable[] = [];
  for (const item of body.requerimientos.slice(0, MAX_AUDIT_REQS)) {
    if (!item || typeof item !== 'object') continue;
    const x = item as Record<string, unknown>;
    const codigo = optionalText(x.codigo, 'requerimiento.codigo', 30);
    const enunciado = optionalText(x.enunciado, 'requerimiento.enunciado', 700);
    if (!codigo || !enunciado) continue;
    requerimientos.push({
      codigo: codigo.toUpperCase(),
      enunciado,
      modulo: optionalText(x.modulo, 'requerimiento.modulo', 80),
      tipo: optionalText(x.tipo, 'requerimiento.tipo', 60),
      prioridad: optionalText(x.prioridad, 'requerimiento.prioridad', 30),
    });
  }

  if (requerimientos.length === 0) {
    throw new HttpError(400, 'INVALID_INPUT', 'No se encontraron requerimientos válidos para auditar.');
  }

  const contexto = optionalText(body.contexto, 'contexto', MAX_AUDIT_CONTEXTO);
  const codigosValidos = new Set(requerimientos.map((r) => r.codigo));

  return async (ia) => {
    const text = await runModel(buildAuditPrompt(requerimientos, contexto), ia, {
      temperature: 0.2,
      responseSchema: ESQUEMA_AUDITORIA,
      maxOutputTokens: 8192,
    });
    return interpretarAuditoria(text, codigosValidos);
  };
};

const ROUTES: Record<string, Ruta> = {
  '/generate-single': { handler: handleGenerateSingle, job: 'ninguno' },
  '/generate-bulk': { handler: handleGenerateBulk, job: 'ninguno' },
  '/evaluate': { handler: handleEvaluate, job: 'ninguno' },
  '/extract-text': { handler: handleExtractText, job: 'ninguno' },
  '/audit': { handler: handleAudit, job: 'ninguno' },
  '/generation/plan': { handler: handleGenerationPlan, job: 'plan' },
  '/generation/area': { handler: handleGenerationArea, job: 'job', generaResultado: true },
  '/generation/cobertura': { handler: handleGenerationCobertura, job: 'job' },
  '/generation/embed': { handler: handleGenerationEmbed, job: 'job' },
};

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ejecutarConJob(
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

// ---------------------------------------------------------------------------
// Administración de API keys propias (/keys)
// ---------------------------------------------------------------------------

async function leerJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'INVALID_INPUT', 'El cuerpo debe ser un objeto JSON.');
  }
}

async function manejarRutasKeys(
  request: Request,
  pathname: string,
  env: Env,
  uid: string,
  cors: Record<string, string>
): Promise<Response | null> {
  if (pathname === '/keys' && request.method === 'GET') {
    const keys = await listarKeysUsuario(env.DB, uid);
    return json({ data: { keys, proveedores: CATALOGO_PROVEEDORES } }, 200, cors);
  }

  if (pathname === '/keys' && request.method === 'POST') {
    const body = await leerJsonBody(request);
    const key = await crearKeyUsuario(env.DB, env.API_KEYS_SECRET, uid, {
      nombre: body.nombre,
      proveedor: body.proveedor,
      modelo: body.modelo,
      apiKey: body.apiKey,
      esPredeterminada: body.esPredeterminada,
      umbralTokensDia: body.umbralTokensDia,
    });
    return json({ data: key }, 201, cors);
  }

  const testMatch = /^\/keys\/([^/]+)\/test$/.exec(pathname);
  if (testMatch && request.method === 'POST') {
    const keyId = decodeURIComponent(testMatch[1]);
    const key = await probarKeyUsuario(env.DB, env.API_KEYS_SECRET, uid, keyId);
    return json({ data: key }, 200, cors);
  }

  const itemMatch = /^\/keys\/([^/]+)$/.exec(pathname);
  if (itemMatch) {
    const keyId = decodeURIComponent(itemMatch[1]);
    if (request.method === 'PATCH') {
      const body = await leerJsonBody(request);
      const key = await actualizarKeyUsuario(env.DB, env.API_KEYS_SECRET, uid, keyId, {
        nombre: body.nombre,
        modelo: body.modelo,
        apiKey: body.apiKey,
        esPredeterminada: body.esPredeterminada,
        umbralTokensDia: body.umbralTokensDia,
      });
      return json({ data: key }, 200, cors);
    }
    if (request.method === 'DELETE') {
      await eliminarKeyUsuario(env.DB, uid, keyId);
      return json({ data: { eliminado: true } }, 200, cors);
    }
  }

  if (pathname.startsWith('/keys')) {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Método o ruta no válida en /keys.');
  }

  return null;
}

// ---------------------------------------------------------------------------
// Entrada principal
// ---------------------------------------------------------------------------

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env);
    const { pathname } = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: Object.keys(cors).length ? 204 : 403, headers: cors });
    }

    try {
      if (origin && !Object.keys(cors).length) {
        throw new HttpError(403, 'FORBIDDEN_ORIGIN', 'Origen no permitido.');
      }

      // 1. Sesión de Firebase
      const token = getBearerToken(request);
      if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Debes iniciar sesión para usar la IA.');

      let uid: string;
      try {
        const user = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
        if (env.REQUIRE_EMAIL_VERIFIED === 'true' && !user.emailVerified) {
          throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Verifica tu correo para usar la IA.');
        }
        uid = user.uid;
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(401, 'UNAUTHENTICATED', 'Sesión inválida o expirada. Vuelve a iniciar sesión.');
      }

      // 2. Protección HTTP anti-abuso (muy holgada para no frenar lotes ni UI)
      const { success } = await env.USER_LIMITER.limit({ key: uid });
      if (!success) {
        throw new HttpError(
          429,
          'RATE_LIMITED',
          'Demasiadas peticiones por minuto al servidor. Espera un momento.',
          { 'Retry-After': '30' }
        );
      }

      // 3. Administración de API keys del usuario
      const respuestaKeys = await manejarRutasKeys(request, pathname, env, uid, cors);
      if (respuestaKeys) return respuestaKeys;

      // 4. Rutas de generación / análisis de IA
      const route = ROUTES[pathname];
      if (!route) throw new HttpError(404, 'NOT_FOUND', 'Ruta no encontrada.');
      if (request.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Usa POST.');

      const body = await leerJsonBody(request);
      const execute = route.handler(body);

      const apiKeyId = optionalText(body.apiKeyId, 'apiKeyId', 80);
      const key = await resolverKeyParaEjecucion(env.DB, env.API_KEYS_SECRET, uid, apiKeyId);

      const ia: ContextoIA = {
        env,
        uid,
        key,
        tipo: pathname.slice(1),
        tokensPeticion: 0,
        tokensHoy: 0,
      };
      const result = await ejecutarConJob(route.job, execute, body, uid, ia, route.generaResultado);

      return json(
        {
          data: result,
          meta: {
            apiKeyId: key.id,
            tokensUsados: ia.tokensPeticion,
            tokensHoy: ia.tokensHoy,
            umbralTokensDia: key.umbralTokensDia,
            rateLimit: ia.rateLimit ?? null,
          },
        },
        200,
        cors
      );
    } catch (err) {
      if (err instanceof HttpError) {
        return json({ error: { code: err.code, message: err.message } }, err.status, {
          ...cors,
          ...err.headers,
        });
      }
      if (err instanceof KeyRepoError) {
        return json({ error: { code: err.code, message: err.message } }, err.status, cors);
      }
      if (err instanceof ProviderApiError) {
        const status =
          err.kind === 'KEY_INVALID' || err.kind === 'MODEL_NOT_FOUND'
            ? 400
            : err.kind === 'KEY_QUOTA_EXCEEDED' || err.kind === 'KEY_RATE_LIMITED'
              ? 429
              : 502;
        const code =
          err.kind === 'PROVIDER_UNAVAILABLE'
            ? 'UNAVAILABLE'
            : err.kind === 'INVALID_REQUEST'
              ? 'INVALID_INPUT'
              : err.kind;
        return json({ error: { code, message: err.message } }, status, {
          ...cors,
          ...(err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {}),
        });
      }
      if (err instanceof CryptoConfigError) {
        return json({ error: { code: 'SERVER_MISCONFIGURED', message: err.message } }, 503, cors);
      }
      console.error('Error inesperado:', err instanceof Error ? err.message : err);
      return json({ error: { code: 'INTERNAL', message: 'Error interno.' } }, 500, cors);
    }
  },
} satisfies ExportedHandler<Env>;
