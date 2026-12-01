import { auth } from "./firebase";
import { IndiceDuplicados, clasificarDuplicado } from "./dedup-requerimientos";
import { fragmentosRelevantes, UMBRAL_CONTEXTO_RESUMIDO } from "./contexto-ia";
import {
  actualizarMetricasLocalesKey,
  registrarFalloLocalKey,
  type MetaUsoKey,
} from "./services/ai-keys-service";
import type { ElementoSintactico } from "./database.types";

export type { ElementoSintactico };

// Las llamadas a Gemini se hacen en un Cloudflare Worker (workers/ai-proxy).
// La key de Gemini vive allí como secreto; el navegador solo envía el ID token
// de Firebase y los parámetros. Los prompts se construyen en el Worker.
// La URL del Worker es pública (no es un secreto): se usa la desplegada en Cloudflare y
// NEXT_PUBLIC_AI_API_URL solo hace falta para apuntar a otro Worker (p. ej. uno local).
const AI_API_URL_POR_DEFECTO = "https://easyreq-ai.easy-req.workers.dev";
const AI_API_URL = (process.env.NEXT_PUBLIC_AI_API_URL || AI_API_URL_POR_DEFECTO).replace(/\/+$/, "");

export interface AIRequirement {
  name: string;
  type_furps: 'Functionality' | 'Usability' | 'Reliability' | 'Performance' | 'Supportability';
  ai_evaluation: {
    actor: boolean;
    accion: boolean;
    objeto: boolean;
    datos_entrada: boolean;
    resultado: boolean;
  };
  ai_observations?: string;
  /** Segmentos sintácticos del patrón usado al redactar (presentes cuando se eligió un patrón). */
  elementos_sintaxis?: ElementoSintactico[];
  /** false cuando la entrada no da base para un requerimiento; entonces `motivo` explica qué falta. */
  valido?: boolean;
  motivo?: string;
}

export type AIErrorCode =
  | 'UNAUTHENTICATED'
  | 'EMAIL_NOT_VERIFIED'
  | 'RATE_LIMITED'
  | 'DAILY_LIMIT'
  | 'INVALID_INPUT'
  | 'UNAVAILABLE'
  // Generación iterativa (KAN-40): la corrida caducó o no es del usuario / gastó sus llamadas.
  | 'JOB_INVALID'
  | 'JOB_LIMIT'
  // Límite global de la plataforma (KAN-43): en cola por el minuto en curso / tope del día agotado.
  | 'GLOBAL_BUSY'
  | 'GLOBAL_DAILY_LIMIT'
  // BYOK multi-proveedor: errores específicos de la API del usuario.
  | 'NO_API_KEY'
  | 'KEY_NOT_FOUND'
  | 'KEY_INVALID'
  | 'KEY_RATE_LIMITED'
  | 'KEY_QUOTA_EXCEEDED'
  | 'MODEL_NOT_FOUND'
  | 'SERVER_MISCONFIGURED';

/** Error del servicio de IA con un mensaje apto para mostrar al usuario. */
export class AIError extends Error {
  /** Segundos que pide esperar el servicio antes de reintentar (cabecera Retry-After). */
  constructor(public code: AIErrorCode, message: string, public retryAfter?: number) {
    super(message);
    this.name = 'AIError';
  }
}

/** Recibe los segundos que falta esperar en la cola, o undefined cuando la espera termina. */
export type AvisoEspera = (segundos: number | undefined) => void;

/** Espera en cola a lo sumo esto por intento; más (p. ej. el tope del día) se trata como error. */
const MAX_ESPERA_COLA_S = 120;
const MAX_ESPERAS_COLA = 10;

/**
 * Llama a un endpoint del Worker de IA. Si la plataforma está ocupada (429 GLOBAL_BUSY, KAN-43),
 * espera lo que diga Retry-After, avisa con `onEspera` ("En cola, continúa en N s") y reintenta solo.
 */
async function callAI<T>(path: string, body: Record<string, unknown>, signal?: AbortSignal, onEspera?: AvisoEspera): Promise<T> {
  for (let espera = 0; ; espera++) {
    try {
      return await llamarWorker<T>(path, body, signal);
    } catch (err) {
      const segundos = err instanceof AIError && err.code === 'GLOBAL_BUSY' ? err.retryAfter ?? 30 : 0;
      if (!segundos || segundos > MAX_ESPERA_COLA_S || espera >= MAX_ESPERAS_COLA) throw err;
      await esperarConCuenta(segundos, signal, onEspera);
    }
  }
}

/** Espera `segundos` avisando cada segundo cuántos faltan (para la cuenta atrás de la interfaz). */
async function esperarConCuenta(segundos: number, signal: AbortSignal | undefined, onEspera?: AvisoEspera): Promise<void> {
  try {
    for (let s = Math.ceil(segundos); s > 0; s--) {
      onEspera?.(s);
      await esperar(1000, signal);
    }
  } finally {
    onEspera?.(undefined);
  }
}

/**
 * Llama a un endpoint del Worker de IA con el ID token del usuario actual.
 * Lanza `AIError` si no hay sesión, si se superó el límite o si el servicio falla.
 */
async function llamarWorker<T>(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (!AI_API_URL) {
    console.error('[EasyReq] Falta NEXT_PUBLIC_AI_API_URL en .env.local');
    throw new AIError('UNAVAILABLE', 'El servicio de IA no está configurado.');
  }

  const user = auth.currentUser;
  if (!user) {
    throw new AIError('UNAUTHENTICATED', 'Debes iniciar sesión para usar la IA.');
  }
  const token = await user.getIdToken();

  let res: Response;
  try {
    res = await fetch(`${AI_API_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    // Una cancelación del usuario no es un fallo del servicio: se deja pasar tal cual.
    if (signal?.aborted) throw err;
    throw new AIError('UNAVAILABLE', 'No se pudo conectar con el servicio de IA. Inténtalo de nuevo.');
  }

  const payload = await res.json().catch(() => null) as
    | { data?: T; meta?: MetaUsoKey; error?: { code?: string; message?: string } }
    | null;

  const bodyApiKeyId = typeof body.apiKeyId === 'string' ? body.apiKeyId : undefined;

  if (!res.ok) {
    const code = (payload?.error?.code ?? 'UNAVAILABLE') as AIErrorCode;
    const message = payload?.error?.message ?? 'El servicio de IA no está disponible en este momento.';
    if (code === 'KEY_QUOTA_EXCEEDED') registrarFalloLocalKey(bodyApiKeyId, 'quota_exceeded', message);
    else if (code === 'KEY_INVALID') registrarFalloLocalKey(bodyApiKeyId, 'invalid', message);
    else if (code === 'KEY_RATE_LIMITED') registrarFalloLocalKey(bodyApiKeyId, 'rate_limited', message);
    const retryAfter = Number.parseInt(res.headers.get('Retry-After') ?? '', 10);
    throw new AIError(code, message, Number.isFinite(retryAfter) ? retryAfter : undefined);
  }

  if (payload?.meta) {
    actualizarMetricasLocalesKey(payload.meta);
  }

  return payload?.data as T;
}

/** Qué tan estricta es la IA al redactar: 1 flexible ... 4 literal. 3 es el valor por defecto. */
export type Estrictez = 1 | 2 | 3 | 4;

export const NIVELES_ESTRICTEZ: Record<Estrictez, { nombre: string; descripcion: string }> = {
  1: { nombre: 'Baja', descripcion: 'Completa con detalles habituales del dominio cuando el texto no los da.' },
  2: { nombre: 'Media', descripcion: 'Deduce lo implícito del texto y del contexto, sin inventar cifras.' },
  3: { nombre: 'Alta', descripcion: 'Solo usa lo que escribiste; lo que falte queda «(por definir)».' },
  4: { nombre: 'Máxima', descripcion: 'Literal: si falta actor, acción u objeto, no lo redacta.' }
};

export const ESTRICTEZ_POR_DEFECTO: Estrictez = 3;

/** Opciones de redacción comunes a la generación individual y masiva. */
export interface OpcionesGeneracion {
  /** ID de la API registrada por el usuario con la que se ejecutará la llamada. */
  apiKeyId?: string;
  /** Estructura del patrón elegido. */
  pattern?: string;
  /** Nombre del tipo de requerimiento elegido (p. ej. "Confiabilidad"). */
  tipo?: string;
  estrictez?: Estrictez;
  /** Hasta 3 ejemplos en los que se basa la IA (few-shot). */
  ejemplos?: string[];
  /** Contexto del proyecto (descripción y archivos), ya unido en texto. */
  contexto?: string;
}

export interface ResultadoMasivo {
  valido: boolean;
  motivo?: string;
  areas: Array<{ nombre: string; enfoque: string; cantidad: number }>;
  requerimientos: Array<AIRequirement & { area?: string }>;
}

const cuerpoOpciones = (o: OpcionesGeneracion) => ({
  apiKeyId: o.apiKeyId || undefined,
  pattern: o.pattern || undefined,
  tipo: o.tipo || undefined,
  estrictez: o.estrictez ?? ESTRICTEZ_POR_DEFECTO,
  ejemplos: (o.ejemplos ?? []).map(e => e.trim()).filter(Boolean),
  contexto: o.contexto?.trim() || undefined
});

/**
 * Genera varios requerimientos a partir de un pedido y del contexto del proyecto. La IA decide
 * cuántos según el alcance del pedido (una parte del sistema o el sistema completo).
 */
export async function generateBulkRequirements(userPrompt: string, opciones: OpcionesGeneracion = {}, onEspera?: AvisoEspera): Promise<ResultadoMasivo> {
  const result = await callAI<ResultadoMasivo>('/generate-bulk', { userPrompt, ...cuerpoOpciones(opciones) }, undefined, onEspera);
  return {
    valido: result?.valido !== false,
    motivo: result?.motivo,
    areas: Array.isArray(result?.areas) ? result.areas : [],
    requerimientos: Array.isArray(result?.requerimientos) ? result.requerimientos : []
  };
}

/**
 * Genera un requerimiento a partir del texto del usuario.
 */
export async function generateSingleRequirement(userPrompt: string, opciones: OpcionesGeneracion = {}, onEspera?: AvisoEspera): Promise<AIRequirement | null> {
  const result = await callAI<AIRequirement | null>('/generate-single', { userPrompt, ...cuerpoOpciones(opciones) }, undefined, onEspera);
  return result ?? null;
}

/** Extrae el texto de un PDF (en base64) para usarlo como contexto del proyecto. */
export async function extraerTextoPdf(base64: string, onEspera?: AvisoEspera, apiKeyId?: string): Promise<string> {
  const result = await callAI<{ texto?: string }>(
    '/extract-text',
    { mimeType: 'application/pdf', data: base64, ...(apiKeyId ? { apiKeyId } : {}) },
    undefined,
    onEspera
  );
  return result?.texto ?? '';
}

// ==========================================
// GENERACIÓN ITERATIVA (KAN-40)
// ==========================================
// La IA arma un mapa de áreas y luego redacta cada área por lotes hasta darla por cubierta; al
// final una revisión de cobertura busca lo que falte. Cada paso es una llamada al Worker y este
// orquestador decide cuándo seguir. Toda la corrida cuenta como un solo uso de la cuota diaria:
// el plan abre un "job" y los pasos siguientes lo presentan. Nada se registra: el resultado son
// propuestas que el usuario revisa.

export type AlcanceGeneracion = 'sistema' | 'modulo';
export type OrigenIA = 'explicito' | 'inferido';
export type PrioridadMoSCoW = 'Must' | 'Should' | 'Could' | 'Wont';

export interface AreaGeneracion {
  nombre: string;
  enfoque: string;
  /** Área de calidad que atraviesa todo el sistema (seguridad, rendimiento...). */
  transversal: boolean;
}

export interface PlanGeneracion {
  valido: boolean;
  motivo?: string;
  alcance: AlcanceGeneracion;
  areas: AreaGeneracion[];
  job_id?: string;
  llamadas_restantes?: number;
  /** Resumen del contexto del proyecto para los lotes (KAN-43): el que escribió el plan o uno guardado. */
  resumen_contexto?: string;
}

export interface RequerimientoIA extends AIRequirement {
  origen: OrigenIA;
  prioridad: PrioridadMoSCoW;
  justificacion: string;
  /** Cifras que no aparecen en el pedido ni en el contexto (probablemente inventadas). */
  cifras_sin_respaldo?: string[];
  area?: string;
}

/** Un requerimiento propuesto por la IA, listo para revisar. */
export interface PropuestaIA extends RequerimientoIA {
  clave: string;
  area: string;
  /**
   * Parecido con un requerimiento existente u otra propuesta: léxico (0,6-0,85 de trigramas) o,
   * con `semantico`, por significado (coseno de embeddings ≥ 0,95).
   */
  posibleDuplicado?: MarcaDuplicado;
}

/**
 * Marca de posible duplicado (KAN-49). `etiqueta` es el código del requerimiento existente
 * ("REQ-012") o, si el parecido es otra propuesta, "otra propuesta (Área)"; en ese caso `clave`
 * dice cuál es, para mostrar su número y poder desmarcarla desde la marca.
 */
export interface MarcaDuplicado {
  etiqueta: string;
  texto: string;
  similitud: number;
  semantico?: boolean;
  /** Clave de la otra propuesta cuando el parecido es de la misma generación. */
  clave?: string;
}

/** Convierte lo que devuelve el índice léxico en una marca de duplicado. */
export function marcaDesdeCoincidencia(de: { etiqueta: string; texto: string; similitud: number; ref?: string }): MarcaDuplicado {
  return { etiqueta: de.etiqueta, texto: de.texto, similitud: de.similitud, ...(de.ref ? { clave: de.ref } : {}) };
}

/** Requerimiento que ya tiene el proyecto, en la forma compacta que se manda a la IA. */
export interface RequerimientoExistente {
  codigo: string;
  modulo?: string | null;
  enunciado: string;
}

export type EstadoArea = 'pendiente' | 'generando' | 'completa' | 'detenida' | 'error';

export interface ProgresoArea {
  nombre: string;
  estado: EstadoArea;
  lotes: number;
  /** Propuestas nuevas que aportó (tras quitar repetidos). */
  nuevas: number;
  /** Candidatas descartadas por repetir algo existente o ya generado. */
  descartadas: number;
  /** Subtemas pendientes devueltos por la IA en el último lote de esta área (para reanudar). */
  pendiente?: string[];
  /** Lotes consecutivos con pocas propuestas nuevas (para reanudar). */
  flojos?: number;
  mensaje?: string;
}

export interface ProgresoGeneracion {
  fase: 'plan' | 'revision-plan' | 'areas' | 'cobertura' | 'duplicados' | 'fin';
  areas: ProgresoArea[];
  total: number;
  llamadasRestantes: number;
  /** Segundos que faltan para continuar cuando la corrida está en cola (límite por minuto propio o global). */
  esperando?: number;
}

export interface EstadoInicialIterativo {
  plan: PlanGeneracion;
  areas: AreaGeneracion[];
  progreso: ProgresoGeneracion;
  propuestas: PropuestaIA[];
}

export interface OpcionesIterativas extends OpcionesGeneracion {
  /** 'auto' deja que la IA decida si el pedido es del sistema completo o de un módulo. */
  alcance?: AlcanceGeneracion | 'auto';
  existentes?: RequerimientoExistente[];
  signal?: AbortSignal;
  /** Estado previo para reanudar una corrida interrumpida sin pedir un nuevo plan. */
  estadoInicial?: EstadoInicialIterativo;
  /** Resumen guardado (Firestore) del mismo contexto: si está, el plan no tiene que escribir otro (KAN-43). */
  resumenContexto?: string;
}

export interface CallbacksGeneracion {
  /**
   * Recibe el mapa de áreas y devuelve el que el usuario confirmó (con áreas quitadas, añadidas o
   * renombradas), o null si canceló.
   */
  revisarPlan: (plan: PlanGeneracion) => Promise<AreaGeneracion[] | null>;
  onProgreso?: (progreso: ProgresoGeneracion) => void;
  /** Propuestas nuevas de un lote, ya filtradas de repetidos. */
  onPropuestas?: (nuevas: PropuestaIA[]) => void;
  /** Propuestas que, al final, resultaron parecidas por significado a algo existente u otra propuesta. */
  onDuplicadosSemanticos?: (marcas: Array<{ clave: string; marca: MarcaDuplicado }>) => void;
  /** El plan escribió un resumen nuevo del contexto: para guardarlo y reutilizarlo (KAN-43). */
  onResumenContexto?: (resumen: string) => void;
}

export interface ResultadoIterativo {
  /** completo: terminó; cancelado: el usuario lo detuvo; limite: se agotó el presupuesto; error: falló. */
  estado: 'completo' | 'cancelado' | 'limite' | 'error' | 'invalido';
  motivo?: string;
  codigoError?: AIErrorCode;
  plan: PlanGeneracion | null;
  propuestas: PropuestaIA[];
}

// Topes de la corrida. El Worker impone sus propios límites (60 llamadas por job); estos solo
// reparten el presupuesto para que todas las áreas reciban su parte.
const LOTE_POR_DEFECTO = 20;
const MAX_LOTES_POR_AREA = 8;
const MAX_PROPUESTAS = 400;
/** Lotes seguidos con menos de este número de propuestas nuevas dan el área por agotada. */
const MIN_NUEVAS_POR_LOTE = 3;
const MAX_LOTES_FLOJOS = 2;
const MAX_RONDAS_COBERTURA = 3;
/** Llamadas que se guardan para la cobertura (3 rondas) y la revisión de duplicados por significado. */
const RESERVA_COBERTURA = 4;
/** Áreas que se generan a la vez (el Worker admite 10 peticiones por minuto). */
const AREAS_EN_PARALELO = 2;
const MAX_REINTENTOS = 5;
// Lo que se manda como contexto de existentes: el del área completo y del resto un resumen.
const MAX_EXISTENTES_AREA = 300;
const MAX_LINEA = 700;
const MAX_RESUMEN = 50_000;
const MAX_GENERADOS = 800;
/** Existentes con los que se comparan las propuestas por significado (el Worker admite 600). */
const MAX_EMBED_EXISTENTES = 600;

const normalizarModulo = (texto: string) =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** "REQ-001 | Pagos | enunciado", recortado a `max` caracteres de enunciado. */
const lineaExistente = (r: RequerimientoExistente, max: number) =>
  `${r.codigo} | ${r.modulo?.trim() || 'sin módulo'} | ${r.enunciado.length > max ? `${r.enunciado.slice(0, max)}…` : r.enunciado}`;

/** Resumen acotado de requerimientos existentes, para el plan y la cobertura. */
export function resumirExistentes(existentes: RequerimientoExistente[], maxCaracteres = MAX_RESUMEN): string {
  const lineas: string[] = [];
  let usados = 0;
  for (const r of existentes) {
    const linea = lineaExistente(r, 160);
    if (usados + linea.length + 1 > maxCaracteres) {
      lineas.push(`… y ${existentes.length - lineas.length} requerimientos más.`);
      break;
    }
    lineas.push(linea);
    usados += linea.length + 1;
  }
  return lineas.join('\n');
}

/** ¿El módulo guardado corresponde a esta área? Igual o uno contiene al otro, sin acentos. */
const esDelArea = (modulo: string | null | undefined, area: string) => {
  if (!modulo?.trim()) return false;
  const m = normalizarModulo(modulo);
  const a = normalizarModulo(area);
  return m === a || (m.length >= 4 && a.includes(m)) || (a.length >= 4 && m.includes(a));
};

const esperar = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelado', 'AbortError'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', alAbortar);
      resolve();
    }, ms);
    const alAbortar = () => {
      clearTimeout(t);
      reject(new DOMException('Cancelado', 'AbortError'));
    };
    signal?.addEventListener('abort', alAbortar, { once: true });
  });

const esCancelacion = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

/**
 * Llama al Worker respetando el límite por minuto: ante un 429 RATE_LIMITED espera lo que diga
 * Retry-After y reintenta solo. Un fallo pasajero del servicio se reintenta una vez.
 */
async function llamarConReintentos<T>(
  path: string,
  body: Record<string, unknown>,
  signal: AbortSignal | undefined,
  onEspera: AvisoEspera
): Promise<T> {
  let caidas = 0;
  for (let intento = 0; ; intento++) {
    try {
      return await callAI<T>(path, body, signal, onEspera);
    } catch (err) {
      if (!(err instanceof AIError) || intento >= MAX_REINTENTOS) throw err;
      if (err.code === 'RATE_LIMITED' || err.code === 'KEY_RATE_LIMITED') {
        const segundos = err.retryAfter && err.retryAfter > 0 ? err.retryAfter : 30;
        await esperarConCuenta(segundos, signal, onEspera);
        continue;
      }
      if (err.code === 'UNAVAILABLE' && caidas++ === 0) {
        await esperar(3000, signal);
        continue;
      }
      throw err;
    }
  }
}

/** Ejecuta las tareas con a lo sumo `limite` a la vez. */
async function enParalelo<T>(items: T[], limite: number, tarea: (item: T) => Promise<void>): Promise<void> {
  let siguiente = 0;
  const trabajadores = Array.from({ length: Math.min(limite, items.length) }, async () => {
    while (siguiente < items.length) await tarea(items[siguiente++]);
  });
  await Promise.all(trabajadores);
}

/** Pide el mapa de áreas (abre el job de la corrida y consume 1 uso de la cuota diaria). */
export async function planificarGeneracion(userPrompt: string, opciones: OpcionesIterativas = {}, onEspera?: AvisoEspera): Promise<PlanGeneracion> {
  const contexto = opciones.contexto?.trim() ?? '';
  const resumenGuardado = opciones.resumenContexto?.trim() || undefined;
  // KAN-43: con un contexto largo los lotes necesitan un resumen; el plan lo escribe si no hay uno guardado.
  const pedirResumen = contexto.length > UMBRAL_CONTEXTO_RESUMIDO && !resumenGuardado;
  const result = await callAI<PlanGeneracion>('/generation/plan', {
    userPrompt,
    alcance: opciones.alcance ?? 'auto',
    existentes: opciones.existentes?.length ? resumirExistentes(opciones.existentes) : undefined,
    ...(pedirResumen ? { pedir_resumen: true } : {}),
    ...cuerpoOpciones(opciones)
  }, opciones.signal, onEspera);
  const resumenNuevo = typeof result?.resumen_contexto === 'string' && result.resumen_contexto.trim() ? result.resumen_contexto.trim() : undefined;
  const resumen = pedirResumen ? resumenNuevo : contexto.length > UMBRAL_CONTEXTO_RESUMIDO ? resumenGuardado : undefined;
  return {
    ...(resumen ? { resumen_contexto: resumen } : {}),
    valido: result?.valido !== false,
    motivo: result?.motivo,
    alcance: result?.alcance === 'modulo' ? 'modulo' : 'sistema',
    areas: Array.isArray(result?.areas) ? result.areas : [],
    job_id: result?.job_id,
    llamadas_restantes: result?.llamadas_restantes
  };
}

/**
 * Corre los pasos 2 a 4 de una corrida ya planeada: lotes por área, cobertura y duplicados por
 * significado. `progreso` y `propuestas` vienen ya inicializados (de cero al planear una corrida
 * nueva, o desde lo guardado al reanudar una interrumpida) y se mutan a medida que avanza. Las
 * áreas cuyo estado ya es `completa` se respetan: la corrida se reanuda desde las que quedaron.
 */
async function correrIterativo(ctx: {
  userPrompt: string;
  plan: PlanGeneracion;
  areas: AreaGeneracion[];
  alcance: AlcanceGeneracion;
  jobId: string;
  existentes: RequerimientoExistente[];
  opciones: OpcionesIterativas;
  signal: AbortSignal | undefined;
  callbacks: CallbacksGeneracion;
  progreso: ProgresoGeneracion;
  propuestas: PropuestaIA[];
  indice: IndiceDuplicados;
  secuencia: { valor: number };
}): Promise<ResultadoIterativo> {
  const { userPrompt, plan, areas, alcance, jobId, existentes, opciones, signal, callbacks, progreso, propuestas, indice } = ctx;
  const secuencia = ctx.secuencia;
  const nombres = areas.map(a => a.nombre);
  const avisar = () => callbacks.onProgreso?.({
    ...progreso,
    areas: progreso.areas.map(a => ({ ...a, ...(a.pendiente ? { pendiente: [...a.pendiente] } : {}) }))
  });
  const onEspera = (segundos: number | undefined) => {
    progreso.esperando = segundos;
    avisar();
  };
  const resumenResto = (area: string) =>
    resumirExistentes(existentes.filter(r => !esDelArea(r.modulo, area)), MAX_RESUMEN / 2);
  const existentesArea = (area: string) =>
    existentes
      .filter(r => esDelArea(r.modulo, area))
      .slice(0, MAX_EXISTENTES_AREA)
      .map(r => lineaExistente(r, MAX_LINEA - 20));
  const base = cuerpoOpciones(opciones);
  // KAN-43: un lote no recibe el contexto completo si es largo: el resumen del plan y los fragmentos del área.
  const contextoCompleto = base.contexto ?? '';
  const contextoLote = (area: AreaGeneracion, pendiente: string[]) => {
    if (contextoCompleto.length <= UMBRAL_CONTEXTO_RESUMIDO) return { contexto: base.contexto };
    const resumen = plan.resumen_contexto?.trim();
    return {
      contexto: fragmentosRelevantes(contextoCompleto, { nombre: area.nombre, enfoque: area.enfoque, pendiente }, resumen ? undefined : UMBRAL_CONTEXTO_RESUMIDO),
      ...(resumen ? { resumen_contexto: resumen } : {})
    };
  };

  /** Filtra repetidos, registra las que pasan y devuelve cuántas entraron y cuántas se descartaron. */
  const incorporar = (candidatas: RequerimientoIA[], area: string) => {
    const nuevas: PropuestaIA[] = [];
    let descartadas = 0;
    for (const c of candidatas) {
      if (propuestas.length >= MAX_PROPUESTAS) break;
      const veredicto = clasificarDuplicado(indice, c.name);
      if (veredicto.tipo === 'duplicado') {
        descartadas++;
        continue;
      }
      const propuesta: PropuestaIA = {
        ...c,
        area: c.area || area,
        clave: `${Date.now().toString(36)}-${(secuencia.valor++).toString(36)}`,
        ...(veredicto.tipo === 'posible' ? { posibleDuplicado: marcaDesdeCoincidencia(veredicto.de) } : {})
      };
      indice.agregar(c.name, `otra propuesta (${propuesta.area})`, propuesta.clave);
      nuevas.push(propuesta);
    }
    propuestas.push(...nuevas);
    progreso.total = propuestas.length;
    if (nuevas.length) callbacks.onPropuestas?.(nuevas);
    return { nuevas: nuevas.length, descartadas };
  };

  try {
    // 2. Lotes por área, por rondas.
    // Al reanudar tras una recarga, cualquier área que haya quedado a medias ('generando',
    // 'detenida' o 'error') vuelve a 'pendiente' conservando sus lotes hechos y su lista `pendiente`.
    const estado = areas.map((area, i) => {
      let prev = progreso.areas[i];
      if (!prev) {
        prev = { nombre: area.nombre, estado: 'pendiente', lotes: 0, nuevas: 0, descartadas: 0 };
        progreso.areas[i] = prev;
      }
      const yaCompleta = prev.estado === 'completa';
      if (!yaCompleta) {
        prev.estado = 'pendiente';
        prev.mensaje = undefined;
      }
      return {
        pendiente: Array.isArray(prev.pendiente) ? [...prev.pendiente] : ([] as string[]),
        flojos: prev.flojos ?? 0,
        terminada: yaCompleta
      };
    });

    progreso.fase = 'areas';
    progreso.total = propuestas.length;
    avisar();

    // Lo comparten las áreas que corren en paralelo: un objeto para que el cierre lo vea al día.
    const control: { limite: boolean; error: AIError | null } = { limite: false, error: null };

    const pasoDeArea = async (i: number) => {
      const area = areas[i];
      const p = progreso.areas[i];
      const e = estado[i];
      if (e.terminada || control.error || signal?.aborted) return;
      if (progreso.llamadasRestantes <= RESERVA_COBERTURA || propuestas.length >= MAX_PROPUESTAS) {
        control.limite = true;
        e.terminada = true;
        p.estado = 'detenida';
        p.mensaje = 'Se alcanzó el tope de la corrida.';
        avisar();
        return;
      }
      p.estado = 'generando';
      // La llamada se descuenta antes de hacerla: dos áreas en paralelo no deben gastar la misma.
      progreso.llamadasRestantes--;
      avisar();
      try {
        const lote = await llamarConReintentos<{ requerimientos?: RequerimientoIA[]; completo?: boolean; pendiente?: string[]; llamadas_restantes?: number }>(
          '/generation/area',
          {
            job_id: jobId,
            userPrompt,
            alcance,
            area: { nombre: area.nombre, enfoque: area.enfoque },
            otras_areas: nombres.filter(n => n !== area.nombre),
            existentes_area: existentesArea(area.nombre),
            existentes_resto: resumenResto(area.nombre) || undefined,
            generados: propuestas.filter(x => x.area === area.nombre).slice(-MAX_GENERADOS).map(x => x.name.slice(0, MAX_LINEA)),
            pendiente: e.pendiente,
            lote: Math.min(LOTE_POR_DEFECTO, Math.max(1, MAX_PROPUESTAS - propuestas.length)),
            ...base,
            ...contextoLote(area, e.pendiente)
          },
          signal,
          onEspera
        );
        if (typeof lote?.llamadas_restantes === 'number') progreso.llamadasRestantes = lote.llamadas_restantes;
        const { nuevas, descartadas } = incorporar(Array.isArray(lote?.requerimientos) ? lote.requerimientos : [], area.nombre);
        p.lotes++;
        p.nuevas += nuevas;
        p.descartadas += descartadas;
        e.pendiente = Array.isArray(lote?.pendiente) ? lote.pendiente : [];
        e.flojos = nuevas < MIN_NUEVAS_POR_LOTE ? e.flojos + 1 : 0;
        p.pendiente = e.pendiente;
        p.flojos = e.flojos;
        if (lote?.completo || e.flojos >= MAX_LOTES_FLOJOS || p.lotes >= MAX_LOTES_POR_AREA) {
          e.terminada = true;
          p.estado = 'completa';
          p.pendiente = [];
        } else {
          p.estado = 'pendiente';
        }
      } catch (err) {
        if (esCancelacion(err) || signal?.aborted) return;
        if (err instanceof AIError && err.code === 'JOB_LIMIT') {
          control.limite = true;
          progreso.llamadasRestantes = 0;
        } else if (
          err instanceof AIError &&
          [
            'JOB_INVALID',
            'DAILY_LIMIT',
            'UNAUTHENTICATED',
            'EMAIL_NOT_VERIFIED',
            'NO_API_KEY',
            'KEY_NOT_FOUND',
            'KEY_INVALID',
            'KEY_QUOTA_EXCEEDED',
            'MODEL_NOT_FOUND',
            'SERVER_MISCONFIGURED',
          ].includes(err.code)
        ) {
          // Ningún área podrá seguir: se corta la corrida y se conserva lo generado.
          control.error = err;
        }
        e.terminada = true;
        p.estado = 'error';
        p.mensaje = err instanceof AIError ? err.message : 'No se pudo generar esta área.';
      } finally {
        avisar();
      }
    };

    while (!signal?.aborted && !control.error && estado.some(e => !e.terminada)) {
      const ronda = areas.map((_, i) => i).filter(i => !estado[i].terminada);
      await enParalelo(ronda, AREAS_EN_PARALELO, pasoDeArea);
    }

    if (signal?.aborted) {
      marcarDetenidas(progreso);
      return { estado: 'cancelado', plan, propuestas };
    }
    if (control.error) {
      marcarDetenidas(progreso);
      return { estado: 'error', motivo: control.error.message, codigoError: control.error.code, plan, propuestas };
    }

    // 3. Cobertura en ciclo, mientras encuentre algo y quede presupuesto
    progreso.fase = 'cobertura';
    avisar();
    for (let ronda = 0; ronda < MAX_RONDAS_COBERTURA; ronda++) {
      // La última llamada se guarda para la revisión de duplicados por significado.
      if (signal?.aborted || progreso.llamadasRestantes <= 1 || propuestas.length >= MAX_PROPUESTAS) break;
      progreso.llamadasRestantes--;
      try {
        const respuesta = await llamarConReintentos<{ requerimientos?: RequerimientoIA[]; llamadas_restantes?: number }>(
          '/generation/cobertura',
          {
            job_id: jobId,
            userPrompt,
            alcance,
            areas: nombres,
            generados: propuestas.slice(-MAX_GENERADOS).map(x => `${x.area} | ${x.name.slice(0, 300)}`),
            existentes: existentes.length ? resumirExistentes(existentes, MAX_RESUMEN / 2) : undefined,
            maximo: Math.min(20, MAX_PROPUESTAS - propuestas.length),
            ...base
          },
          signal,
          onEspera
        );
        if (typeof respuesta?.llamadas_restantes === 'number') progreso.llamadasRestantes = respuesta.llamadas_restantes;
        const candidatas = Array.isArray(respuesta?.requerimientos) ? respuesta.requerimientos : [];
        const { nuevas } = incorporar(candidatas, 'Otros');
        // Sumar a cada área lo que la cobertura le añadió.
        for (const x of propuestas.slice(propuestas.length - nuevas)) {
          const p = progreso.areas.find(a => a.nombre === x.area);
          if (p) p.nuevas++;
        }
        avisar();
        if (nuevas === 0) break;
      } catch (err) {
        if (esCancelacion(err) || signal?.aborted) break;
        if (err instanceof AIError && err.code === 'JOB_LIMIT') control.limite = true;
        if (err instanceof AIError && err.code === 'JOB_INVALID') {
          return { estado: 'error', motivo: err.message, codigoError: err.code, plan, propuestas };
        }
        // Sin la revisión, lo generado sigue siendo válido.
        break;
      }
    }

    // 4. Duplicados por significado: una llamada más, opcional. Si falla, quedan las marcas léxicas.
    if (!signal?.aborted && progreso.llamadasRestantes > 0 && propuestas.length > 0) {
      progreso.fase = 'duplicados';
      progreso.llamadasRestantes--;
      avisar();
      try {
        const respuesta = await llamarConReintentos<{ duplicados?: Array<{ indice: number; etiqueta: string; similitud: number }> }>(
          '/generation/embed',
          {
            apiKeyId: opciones.apiKeyId,
            job_id: jobId,
            nuevos: propuestas.map(x => x.name.slice(0, MAX_LINEA)),
            existentes: existentes.slice(0, MAX_EMBED_EXISTENTES).map(e => ({ etiqueta: e.codigo.slice(0, 40), texto: e.enunciado.slice(0, MAX_LINEA) }))
          },
          signal,
          onEspera
        );
        const marcas: Array<{ clave: string; marca: MarcaDuplicado }> = [];
        const textoExistente = new Map(existentes.map(e => [e.codigo, e.enunciado]));
        for (const d of Array.isArray(respuesta?.duplicados) ? respuesta.duplicados : []) {
          const propuesta = propuestas[d.indice];
          if (!propuesta || propuesta.posibleDuplicado) continue;
          // "#3" es otra propuesta de la misma lista (la 3), no un requerimiento existente.
          const otra = /^#(\d+)$/.exec(d.etiqueta);
          const parecida = otra ? propuestas[Number(otra[1])] : undefined;
          const etiqueta = otra ? `otra propuesta (${parecida?.area ?? 'esta generación'})` : d.etiqueta;
          const texto = otra ? parecida?.name ?? '' : textoExistente.get(d.etiqueta) ?? '';
          const marca: MarcaDuplicado = { etiqueta, texto, similitud: d.similitud, semantico: true, ...(parecida ? { clave: parecida.clave } : {}) };
          propuesta.posibleDuplicado = marca;
          marcas.push({ clave: propuesta.clave, marca });
        }
        if (marcas.length) callbacks.onDuplicadosSemanticos?.(marcas);
      } catch (err) {
        if (!esCancelacion(err) && !signal?.aborted) console.warn('No se pudieron revisar los duplicados por significado:', err);
      }
    }

    if (signal?.aborted) {
      marcarDetenidas(progreso);
      return { estado: 'cancelado', plan, propuestas };
    }
    return { estado: control.limite ? 'limite' : 'completo', plan, propuestas };
  } finally {
    progreso.fase = 'fin';
    progreso.esperando = undefined;
    avisar();
  }
}

/**
 * Genera todos los requerimientos del pedido (el sistema completo o un módulo) iterando por áreas.
 * Si recibe `opciones.estadoInicial`, reanuda la corrida desde el estado provisto sin volver a
 * pedir un plan ni consumir otro uso diario.
 */
export async function runIterativeGeneration(
  userPrompt: string,
  opciones: OpcionesIterativas,
  callbacks: CallbacksGeneracion
): Promise<ResultadoIterativo> {
  if (opciones.estadoInicial) {
    const { plan, areas, progreso, propuestas } = opciones.estadoInicial;
    return continuarGeneracion(userPrompt, opciones, callbacks, plan, areas, progreso, propuestas);
  }

  const { signal } = opciones;
  const existentes = opciones.existentes ?? [];
  const propuestas: PropuestaIA[] = [];
  const progreso: ProgresoGeneracion = { fase: 'plan', areas: [], total: 0, llamadasRestantes: 0 };
  // Índice de lo conocido: lo existente desde el principio y cada propuesta al aceptarla.
  const indice = new IndiceDuplicados();
  existentes.forEach(r => indice.agregar(r.enunciado, r.codigo));
  const secuencia = { valor: 0 };
  let plan: PlanGeneracion | null = null;
  try {
    // 1. Plan: pide el mapa de áreas (abre el job de la corrida y consume 1 uso de la cuota diaria).
    const avisar = () => callbacks.onProgreso?.({ ...progreso, areas: progreso.areas.map(a => ({ ...a })) });
    avisar();
    plan = await planificarGeneracion(userPrompt, opciones, segundos => {
      progreso.esperando = segundos;
      avisar();
    });
    if (!plan.valido || plan.areas.length === 0 || !plan.job_id) {
      return { estado: 'invalido', motivo: plan.motivo || 'El pedido no da base para generar requerimientos.', plan, propuestas };
    }
    if (plan.resumen_contexto && plan.resumen_contexto !== opciones.resumenContexto?.trim()) {
      callbacks.onResumenContexto?.(plan.resumen_contexto);
    }
    progreso.llamadasRestantes = plan.llamadas_restantes ?? 0;
    progreso.fase = 'revision-plan';
    avisar();

    const areas = await callbacks.revisarPlan(plan);
    if (!areas || areas.length === 0 || signal?.aborted) return { estado: 'cancelado', plan, propuestas };
    const jobId = plan.job_id;

    progreso.fase = 'areas';
    progreso.areas = areas.map(a => ({ nombre: a.nombre, estado: 'pendiente', lotes: 0, nuevas: 0, descartadas: 0 }));
    avisar();
    return await correrIterativo({
      userPrompt,
      plan,
      areas,
      alcance: plan.alcance,
      jobId,
      existentes,
      opciones,
      signal,
      callbacks,
      progreso,
      propuestas,
      indice,
      secuencia
    });
  } catch (err) {
    if (esCancelacion(err) || signal?.aborted) {
      marcarDetenidas(progreso);
      return { estado: 'cancelado', plan, propuestas };
    }
    return {
      estado: 'error',
      motivo: err instanceof AIError ? err.message : 'No se pudo conectar con el servicio de IA. Inténtalo de nuevo.',
      codigoError: err instanceof AIError ? err.code : undefined,
      plan,
      propuestas
    };
  } finally {
    progreso.fase = 'fin';
    progreso.esperando = undefined;
    callbacks.onProgreso?.({ ...progreso, areas: progreso.areas.map(a => ({ ...a })) });
  }
}

/**
 * Reanuda una corrida guardada sin volver a pedir el plan ni gastar otro uso diario: el job
 * abierto al planear sigue vigente (6 h) y los pasos siguientes solo consumen sus llamadas.
 * Devuelve `error` si el job caducó, agotó sus llamadas o ya no pertenece al usuario.
 */
export async function continuarGeneracion(
  userPrompt: string,
  opciones: OpcionesIterativas,
  callbacks: CallbacksGeneracion,
  plan: PlanGeneracion,
  areas: AreaGeneracion[],
  progresoInicial: ProgresoGeneracion,
  propuestasIniciales: PropuestaIA[]
): Promise<ResultadoIterativo> {
  const { signal } = opciones;
  const existentes = opciones.existentes ?? [];
  const propuestas: PropuestaIA[] = [...propuestasIniciales];
  const progreso: ProgresoGeneracion = {
    ...progresoInicial,
    areas: progresoInicial.areas.map(a => ({
      ...a,
      ...(a.pendiente ? { pendiente: [...a.pendiente] } : {})
    })),
    esperando: undefined
  };
  if (!plan.job_id) {
    return {
      estado: 'error',
      motivo: 'El trabajo guardado ya no es válido. Inicia una generación nueva.',
      codigoError: 'JOB_INVALID',
      plan,
      propuestas
    };
  }
  // Índice de duplicados: lo existente más lo ya generado en esta corrida, para no repetir al reanudar.
  const indice = new IndiceDuplicados();
  existentes.forEach(r => indice.agregar(r.enunciado, r.codigo));
  propuestas.forEach(p => indice.agregar(p.name, `otra propuesta (${p.area})`, p.clave));
  const secuencia = { valor: propuestasIniciales.length };
  return await correrIterativo({
    userPrompt,
    plan,
    areas,
    alcance: plan.alcance,
    jobId: plan.job_id,
    existentes,
    opciones,
    signal,
    callbacks,
    progreso,
    propuestas,
    indice,
    secuencia
  });
}

function marcarDetenidas(progreso: ProgresoGeneracion) {
  for (const a of progreso.areas) {
    if (a.estado === 'pendiente' || a.estado === 'generando') a.estado = 'detenida';
  }
}

import type {
  HallazgoAuditoria,
  RequerimientoAuditable,
  ResultadoAuditoria,
  SeveridadHallazgo,
  TipoHallazgoAuditoria,
} from "../workers/ai-proxy/src/audit-types";

export type {
  HallazgoAuditoria,
  RequerimientoAuditable,
  ResultadoAuditoria,
  SeveridadHallazgo,
  TipoHallazgoAuditoria,
};

/**
 * Audita un conjunto de requerimientos del proyecto contra posibles contradicciones,
 * ambigüedades o huecos funcionales/no funcionales usando el Worker de IA.
 */
export async function auditProjectRequirements(
  requerimientos: RequerimientoAuditable[],
  opciones?: { contexto?: string; signal?: AbortSignal; onEspera?: AvisoEspera }
): Promise<ResultadoAuditoria> {
  return callAI<ResultadoAuditoria>(
    '/audit',
    {
      requerimientos,
      ...(opciones?.contexto ? { contexto: opciones.contexto } : {}),
    },
    opciones?.signal,
    opciones?.onEspera
  );
}
