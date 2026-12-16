import {
  ESTRICTEZ_POR_DEFECTO,
  entradaSinSentido,
  type AlcanceGeneracion,
  type Estrictez,
  type OpcionesRedaccion,
  type VariantePatron,
} from './prompts';

export interface RateLimiter {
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
export const MAX_TEXT = 2000;
export const MAX_PATTERN = 1000;
export const MAX_TIPO = 100;
/** Variantes de un mismo modelo que la IA puede usar (EARS trae 7). */
export const MAX_VARIANTES = 15;
/** Glosario de nombres del sistema y sus actores que el plan fija para todos los lotes. */
export const MAX_TERMINOS = 1500;
export const MAX_EJEMPLOS = 3;
export const MAX_EJEMPLO = 1500;
export const MAX_CONTEXTO = 300_000;
// Generación masiva rápida
export const MAX_AREAS = 8;
export const MAX_POR_AREA = 12;
export const MAX_COBERTURA = 10;
export const MAX_TOTAL = 60;
// PDF de hasta 15 MB (~20 MB en base64)
export const MAX_PDF_BASE64 = 20_000_000;
// Generación iterativa: tope de seguridad por corrida para evitar bucles infinitos sobre la API del usuario
export const GEN_MAX_AREAS = 20;
export const GEN_LOTE_MIN = 15;
export const GEN_LOTE_MAX = 25;
export const GEN_MAX_COBERTURA = 20;
export const GEN_MAX_LLAMADAS_JOB = 60;
export const GEN_MAX_LINEA = 700;
export const GEN_MAX_GENERADOS = 800;
export const GEN_MAX_EXISTENTES_AREA = 300;
export const GEN_MAX_RESUMEN = 60_000;
export const TOKENS_LOTE = 16_384;
export const GEN_MAX_EMBED_NUEVOS = 400;
export const GEN_MAX_EMBED_EXISTENTES = 600;
export const UMBRAL_COSENO = 0.95;
export const GEN_MAX_RESUMEN_CONTEXTO = 8_000;
export const GEN_MAX_CONTEXTO_LOTE = 40_000;

export class HttpError extends Error {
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
// CORS y utilidades HTTP
// ---------------------------------------------------------------------------

function allowedOrigins(env: Env): string[] {
  return env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
}

export function corsHeaders(origin: string | null, env: Env): Record<string, string> {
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

export function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

export async function leerJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'INVALID_INPUT', 'El cuerpo debe ser un objeto JSON.');
  }
}

// ---------------------------------------------------------------------------
// Validación de entrada
// ---------------------------------------------------------------------------

export function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" es obligatorio.`);
  }
  if (value.length > MAX_TEXT) {
    throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" supera ${MAX_TEXT} caracteres.`);
  }
  return value;
}

export function meaningfulText(value: unknown, field: string): string {
  const text = requiredText(value, field);
  const motivo = entradaSinSentido(text);
  if (motivo) throw new HttpError(400, 'INVALID_INPUT', motivo);
  return text;
}

export function optionalPattern(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_INPUT', 'El patrón debe ser texto.');
  if (value.length > MAX_PATTERN) {
    throw new HttpError(400, 'INVALID_INPUT', `El patrón supera ${MAX_PATTERN} caracteres.`);
  }
  return value;
}

export function optionalText(value: unknown, field: string, max: number): string | undefined {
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

export function listaTextos(value: unknown, field: string, maxItems: number, maxLen = GEN_MAX_LINEA): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new HttpError(400, 'INVALID_INPUT', `El campo "${field}" debe ser una lista de hasta ${maxItems} textos.`);
  }
  return value
    .map((v) => optionalText(v, field, maxLen))
    .filter((v): v is string => !!v);
}

export function alcanceDe(value: unknown, admiteAuto: boolean): AlcanceGeneracion | 'auto' {
  if (value === 'sistema' || value === 'modulo') return value;
  if (admiteAuto && (value === undefined || value === null || value === 'auto')) return 'auto';
  throw new HttpError(400, 'INVALID_INPUT', 'El alcance debe ser "sistema" o "modulo".');
}

/** Otras variantes del mismo modelo (p. ej. las de EARS), para no forzar todo en una sola. */
function variantesDe(value: unknown): VariantePatron[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_VARIANTES) {
    throw new HttpError(400, 'INVALID_INPUT', `Puedes dar hasta ${MAX_VARIANTES} variantes del patrón.`);
  }
  const vistas = new Set<string>();
  const variantes: VariantePatron[] = [];
  for (const v of value) {
    if (!v || typeof v !== 'object') continue;
    const reg = v as Record<string, unknown>;
    const nombre = optionalText(reg.nombre, 'variantes.nombre', 80);
    const patron = optionalPattern(reg.patron);
    if (!nombre || !patron || vistas.has(nombre)) continue;
    vistas.add(nombre);
    variantes.push({ nombre, patron });
  }
  return variantes;
}

export function opcionesRedaccion(body: Record<string, unknown>): OpcionesRedaccion {
  const variantes = variantesDe(body.variantes);
  const terminos = optionalText(body.terminos, 'terminos', MAX_TERMINOS);
  return {
    ...(variantes.length > 1 ? { variantes } : {}),
    ...(terminos ? { terminos } : {}),
    pattern: optionalPattern(body.pattern),
    tipo: optionalText(body.tipo, 'tipo', MAX_TIPO),
    estrictez: estrictezDe(body.estrictez),
    ejemplos: ejemplosDe(body.ejemplos),
    contexto: optionalText(body.contexto, 'contexto', MAX_CONTEXTO),
  };
}
