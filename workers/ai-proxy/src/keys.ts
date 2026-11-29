import { cifrarApiKey, descifrarApiKey, enmascararApiKey } from './crypto';
import {
  CATALOGO_PROVEEDORES,
  esProveedorValido,
  obtenerAdaptador,
  type ProveedorIA,
  type RateLimitProveedor,
  type UsoTokensProveedor,
} from './providers';

const MAX_KEYS_POR_USUARIO = 20;

export type EstadoSaludKey = 'ok' | 'rate_limited' | 'quota_exceeded' | 'invalid';

export interface ApiKeyResumen {
  id: string;
  nombre: string;
  proveedor: ProveedorIA;
  modelo: string;
  mascara: string;
  es_predeterminada: boolean;
  umbral_tokens_dia: number | null;
  ultimo_estado: EstadoSaludKey;
  ultimo_error: string | null;
  ultimo_estado_at: string | null;
  ratelimit_restante_tokens: number | null;
  ratelimit_limite_tokens: number | null;
  llamadas_hoy: number;
  tokens_entrada_hoy: number;
  tokens_salida_hoy: number;
  tokens_hoy: number;
  created_at: string;
  last_used_at: string | null;
}

export interface KeyDescifrada {
  id: string;
  nombre: string;
  proveedor: ProveedorIA;
  modelo: string;
  apiKey: string;
  umbralTokensDia: number | null;
}

export class KeyRepoError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'KeyRepoError';
  }
}

let tablasKeys: Promise<void> | null = null;
/**
 * Crea las tablas de bóveda y consumo por API key la primera vez que la instancia
 * del Worker las necesita (idempotente, coincide con migrations/byok-user-api-keys.sql).
 */
export function asegurarTablasKeys(db: D1Database): Promise<void> {
  tablasKeys ??= db
    .batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS user_api_keys (
           id                        TEXT PRIMARY KEY,
           uid                       TEXT NOT NULL,
           nombre                    TEXT NOT NULL,
           proveedor                 TEXT NOT NULL,
           modelo                    TEXT NOT NULL,
           mascara                   TEXT NOT NULL,
           ciphertext_b64            TEXT NOT NULL,
           iv_b64                    TEXT NOT NULL,
           es_predeterminada         INTEGER NOT NULL DEFAULT 0,
           umbral_tokens_dia         INTEGER,
           ultimo_estado             TEXT NOT NULL DEFAULT 'ok',
           ultimo_error              TEXT,
           ultimo_estado_at          TEXT,
           ratelimit_restante_tokens INTEGER,
           ratelimit_limite_tokens   INTEGER,
           created_at                TEXT NOT NULL,
           last_used_at              TEXT
         )`
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_user_api_keys_uid ON user_api_keys (uid, created_at)'),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS user_api_key_usage (
           key_id         TEXT NOT NULL,
           day            TEXT NOT NULL,
           llamadas       INTEGER NOT NULL DEFAULT 0,
           tokens_entrada INTEGER NOT NULL DEFAULT 0,
           tokens_salida  INTEGER NOT NULL DEFAULT 0,
           PRIMARY KEY (key_id, day)
         )`
      ),
    ])
    .then(() => undefined)
    .catch((err) => {
      tablasKeys = null;
      throw err;
    });
  return tablasKeys;
}

interface FilaKeyConUso {
  id: string;
  uid: string;
  nombre: string;
  proveedor: string;
  modelo: string;
  mascara: string;
  es_predeterminada: number;
  umbral_tokens_dia: number | null;
  ultimo_estado: string;
  ultimo_error: string | null;
  ultimo_estado_at: string | null;
  ratelimit_restante_tokens: number | null;
  ratelimit_limite_tokens: number | null;
  created_at: string;
  last_used_at: string | null;
  llamadas_hoy: number | null;
  tokens_entrada_hoy: number | null;
  tokens_salida_hoy: number | null;
}

interface FilaKeySecreta {
  id: string;
  uid: string;
  nombre: string;
  proveedor: string;
  modelo: string;
  ciphertext_b64: string;
  iv_b64: string;
  umbral_tokens_dia: number | null;
}

const diaActualUtc = (ahora = new Date()) => ahora.toISOString().slice(0, 10);

function normalizarEstadoSalud(
  estadoRaw: string,
  estadoAt: string | null,
  hoyUtc: string
): { estado: EstadoSaludKey; error: string | null } {
  const validos: EstadoSaludKey[] = ['ok', 'rate_limited', 'quota_exceeded', 'invalid'];
  const estado = validos.includes(estadoRaw as EstadoSaludKey)
    ? (estadoRaw as EstadoSaludKey)
    : 'ok';
  if (estado === 'ok' || estado === 'invalid') {
    return { estado, error: null };
  }
  // Los límites de cuota diaria o por minuto de un día UTC anterior ya expiraron hoy.
  const mismoDia = typeof estadoAt === 'string' && estadoAt.slice(0, 10) === hoyUtc;
  if (!mismoDia) {
    return { estado: 'ok', error: null };
  }
  if (estado === 'rate_limited' && estadoAt) {
    const transcurridoMs = Date.now() - Date.parse(estadoAt);
    if (Number.isFinite(transcurridoMs) && transcurridoMs > 2 * 60 * 1000) {
      return { estado: 'ok', error: null };
    }
  }
  return { estado, error: undefined as unknown as string | null };
}

function mapearResumen(fila: FilaKeyConUso, hoyUtc: string): ApiKeyResumen {
  const norm = normalizarEstadoSalud(fila.ultimo_estado, fila.ultimo_estado_at, hoyUtc);
  const entrada = Number(fila.tokens_entrada_hoy) || 0;
  const salida = Number(fila.tokens_salida_hoy) || 0;
  return {
    id: fila.id,
    nombre: fila.nombre,
    proveedor: esProveedorValido(fila.proveedor) ? fila.proveedor : 'gemini',
    modelo: fila.modelo,
    mascara: fila.mascara,
    es_predeterminada: fila.es_predeterminada === 1,
    umbral_tokens_dia: fila.umbral_tokens_dia ?? null,
    ultimo_estado: norm.estado,
    ultimo_error: norm.estado === 'ok' ? null : fila.ultimo_error,
    ultimo_estado_at: norm.estado === 'ok' ? null : fila.ultimo_estado_at,
    ratelimit_restante_tokens: fila.ratelimit_restante_tokens ?? null,
    ratelimit_limite_tokens: fila.ratelimit_limite_tokens ?? null,
    llamadas_hoy: Number(fila.llamadas_hoy) || 0,
    tokens_entrada_hoy: entrada,
    tokens_salida_hoy: salida,
    tokens_hoy: entrada + salida,
    created_at: fila.created_at,
    last_used_at: fila.last_used_at ?? null,
  };
}

function validarCamposTexto(input: {
  nombre?: unknown;
  proveedor?: unknown;
  modelo?: unknown;
  apiKey?: unknown;
  umbralTokensDia?: unknown;
}) {
  const nombre = typeof input.nombre === 'string' ? input.nombre.trim() : '';
  if (!nombre || nombre.length > 60) {
    throw new KeyRepoError(400, 'INVALID_INPUT', 'El nombre de la API debe tener entre 1 y 60 caracteres.');
  }
  if (!esProveedorValido(input.proveedor)) {
    throw new KeyRepoError(400, 'INVALID_INPUT', 'Proveedor no soportado. Elige Google Gemini, OpenAI o Anthropic.');
  }
  const modeloCrudo = typeof input.modelo === 'string' ? input.modelo.trim() : '';
  const modelo = modeloCrudo || CATALOGO_PROVEEDORES[input.proveedor].modeloPorDefecto;
  if (modelo.length > 80 || /\s/.test(modelo)) {
    throw new KeyRepoError(400, 'INVALID_INPUT', 'El identificador del modelo no es válido.');
  }
  let umbral: number | null = null;
  if (input.umbralTokensDia !== undefined && input.umbralTokensDia !== null && input.umbralTokensDia !== '') {
    const n = Number(input.umbralTokensDia);
    if (!Number.isFinite(n) || n < 1000 || n > 1_000_000_000) {
      throw new KeyRepoError(400, 'INVALID_INPUT', 'El umbral diario de tokens debe ser mayor o igual a 1,000.');
    }
    umbral = Math.round(n);
  }
  return { nombre, proveedor: input.proveedor, modelo, umbral };
}

function validarFormatoApiKey(raw: unknown): string {
  const apiKey = typeof raw === 'string' ? raw.trim() : '';
  if (apiKey.length < 10 || apiKey.length > 300 || /\s/.test(apiKey)) {
    throw new KeyRepoError(400, 'INVALID_INPUT', 'La clave de API no tiene un formato válido.');
  }
  return apiKey;
}

export async function listarKeysUsuario(db: D1Database, uid: string): Promise<ApiKeyResumen[]> {
  await asegurarTablasKeys(db);
  const hoy = diaActualUtc();
  const res = await db
    .prepare(
      `SELECT k.id, k.uid, k.nombre, k.proveedor, k.modelo, k.mascara,
              k.es_predeterminada, k.umbral_tokens_dia,
              k.ultimo_estado, k.ultimo_error, k.ultimo_estado_at,
              k.ratelimit_restante_tokens, k.ratelimit_limite_tokens,
              k.created_at, k.last_used_at,
              u.llamadas AS llamadas_hoy,
              u.tokens_entrada AS tokens_entrada_hoy,
              u.tokens_salida AS tokens_salida_hoy
       FROM user_api_keys k
       LEFT JOIN user_api_key_usage u ON u.key_id = k.id AND u.day = ?2
       WHERE k.uid = ?1
       ORDER BY k.es_predeterminada DESC, k.created_at DESC`
    )
    .bind(uid, hoy)
    .all<FilaKeyConUso>();
  return (res.results ?? []).map((f) => mapearResumen(f, hoy));
}

async function obtenerKeyResumen(db: D1Database, uid: string, keyId: string): Promise<ApiKeyResumen | null> {
  const hoy = diaActualUtc();
  const fila = await db
    .prepare(
      `SELECT k.id, k.uid, k.nombre, k.proveedor, k.modelo, k.mascara,
              k.es_predeterminada, k.umbral_tokens_dia,
              k.ultimo_estado, k.ultimo_error, k.ultimo_estado_at,
              k.ratelimit_restante_tokens, k.ratelimit_limite_tokens,
              k.created_at, k.last_used_at,
              u.llamadas AS llamadas_hoy,
              u.tokens_entrada AS tokens_entrada_hoy,
              u.tokens_salida AS tokens_salida_hoy
       FROM user_api_keys k
       LEFT JOIN user_api_key_usage u ON u.key_id = k.id AND u.day = ?3
       WHERE k.id = ?1 AND k.uid = ?2`
    )
    .bind(keyId, uid, hoy)
    .first<FilaKeyConUso>();
  return fila ? mapearResumen(fila, hoy) : null;
}

export async function crearKeyUsuario(
  db: D1Database,
  secret: string,
  uid: string,
  input: {
    nombre: unknown;
    proveedor: unknown;
    modelo?: unknown;
    apiKey: unknown;
    esPredeterminada?: unknown;
    umbralTokensDia?: unknown;
  }
): Promise<ApiKeyResumen> {
  await asegurarTablasKeys(db);
  const { nombre, proveedor, modelo, umbral } = validarCamposTexto(input);
  const apiKey = validarFormatoApiKey(input.apiKey);

  const existentes = await db
    .prepare('SELECT COUNT(*) AS total FROM user_api_keys WHERE uid = ?1')
    .bind(uid)
    .first<{ total: number }>();
  const total = Number(existentes?.total) || 0;
  if (total >= MAX_KEYS_POR_USUARIO) {
    throw new KeyRepoError(
      400,
      'INVALID_INPUT',
      `Puedes registrar como máximo ${MAX_KEYS_POR_USUARIO} APIs en tu cuenta.`
    );
  }

  // Validación en vivo contra el proveedor antes de guardar (key + modelo elegido, sin gastar tokens)
  await obtenerAdaptador(proveedor).validarKey(apiKey, modelo);

  const { ciphertextB64, ivB64 } = await cifrarApiKey(apiKey, uid, secret);
  const id = crypto.randomUUID();
  const ahora = new Date().toISOString();
  const esPredeterminada = total === 0 || input.esPredeterminada === true;
  const mascara = enmascararApiKey(apiKey);

  const stmts: D1PreparedStatement[] = [];
  if (esPredeterminada) {
    stmts.push(
      db.prepare('UPDATE user_api_keys SET es_predeterminada = 0 WHERE uid = ?1').bind(uid)
    );
  }
  stmts.push(
    db
      .prepare(
        `INSERT INTO user_api_keys (
           id, uid, nombre, proveedor, modelo, mascara,
           ciphertext_b64, iv_b64, es_predeterminada, umbral_tokens_dia,
           ultimo_estado, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'ok', ?11)`
      )
      .bind(id, uid, nombre, proveedor, modelo, mascara, ciphertextB64, ivB64, esPredeterminada ? 1 : 0, umbral, ahora)
  );
  await db.batch(stmts);

  const creada = await obtenerKeyResumen(db, uid, id);
  if (!creada) throw new KeyRepoError(500, 'INTERNAL', 'No se pudo recuperar la API recién registrada.');
  return creada;
}

export async function actualizarKeyUsuario(
  db: D1Database,
  secret: string,
  uid: string,
  keyId: string,
  patch: {
    nombre?: unknown;
    modelo?: unknown;
    apiKey?: unknown;
    esPredeterminada?: unknown;
    umbralTokensDia?: unknown;
  }
): Promise<ApiKeyResumen> {
  await asegurarTablasKeys(db);
  const actual = await db
    .prepare('SELECT id, uid, nombre, proveedor, modelo, umbral_tokens_dia, es_predeterminada FROM user_api_keys WHERE id = ?1 AND uid = ?2')
    .bind(keyId, uid)
    .first<{
      id: string;
      uid: string;
      nombre: string;
      proveedor: string;
      modelo: string;
      umbral_tokens_dia: number | null;
      es_predeterminada: number;
    }>();
  if (!actual) {
    throw new KeyRepoError(404, 'KEY_NOT_FOUND', 'La API solicitada no existe.');
  }

  const { nombre, proveedor, modelo, umbral } = validarCamposTexto({
    nombre: patch.nombre !== undefined ? patch.nombre : actual.nombre,
    proveedor: actual.proveedor,
    modelo: patch.modelo !== undefined ? patch.modelo : actual.modelo,
    umbralTokensDia: patch.umbralTokensDia !== undefined ? patch.umbralTokensDia : actual.umbral_tokens_dia,
  });

  const stmts: D1PreparedStatement[] = [];
  if (patch.esPredeterminada === true) {
    stmts.push(
      db.prepare('UPDATE user_api_keys SET es_predeterminada = 0 WHERE uid = ?1').bind(uid)
    );
  }

  if (patch.apiKey !== undefined && typeof patch.apiKey === 'string' && patch.apiKey.trim().length > 0) {
    const nuevaApiKey = validarFormatoApiKey(patch.apiKey);
    await obtenerAdaptador(proveedor).validarKey(nuevaApiKey, modelo);
    const { ciphertextB64, ivB64 } = await cifrarApiKey(nuevaApiKey, uid, secret);
    const nuevaMascara = enmascararApiKey(nuevaApiKey);
    stmts.push(
      db
        .prepare(
          `UPDATE user_api_keys
           SET nombre = ?3, modelo = ?4, umbral_tokens_dia = ?5,
               es_predeterminada = ?6, ciphertext_b64 = ?7, iv_b64 = ?8, mascara = ?9,
               ultimo_estado = 'ok', ultimo_error = NULL, ultimo_estado_at = NULL
           WHERE id = ?1 AND uid = ?2`
        )
        .bind(
          keyId,
          uid,
          nombre,
          modelo,
          umbral,
          patch.esPredeterminada === true ? 1 : actual.es_predeterminada,
          ciphertextB64,
          ivB64,
          nuevaMascara
        )
    );
  } else {
    if (modelo !== actual.modelo) {
      const keyActual = await resolverKeyParaEjecucion(db, secret, uid, keyId);
      await obtenerAdaptador(proveedor).validarKey(keyActual.apiKey, modelo);
    }
    stmts.push(
      db
        .prepare(
          `UPDATE user_api_keys
           SET nombre = ?3, modelo = ?4, umbral_tokens_dia = ?5,
               es_predeterminada = ?6${modelo !== actual.modelo ? ", ultimo_estado = 'ok', ultimo_error = NULL, ultimo_estado_at = NULL" : ''}
           WHERE id = ?1 AND uid = ?2`
        )
        .bind(
          keyId,
          uid,
          nombre,
          modelo,
          umbral,
          patch.esPredeterminada === true ? 1 : actual.es_predeterminada
        )
    );
  }

  await db.batch(stmts);
  const actualizada = await obtenerKeyResumen(db, uid, keyId);
  if (!actualizada) throw new KeyRepoError(404, 'KEY_NOT_FOUND', 'La API ya no existe.');
  return actualizada;
}

export async function eliminarKeyUsuario(db: D1Database, uid: string, keyId: string): Promise<void> {
  await asegurarTablasKeys(db);
  const actual = await db
    .prepare('SELECT es_predeterminada FROM user_api_keys WHERE id = ?1 AND uid = ?2')
    .bind(keyId, uid)
    .first<{ es_predeterminada: number }>();
  if (!actual) {
    throw new KeyRepoError(404, 'KEY_NOT_FOUND', 'La API solicitada no existe.');
  }

  await db.batch([
    db.prepare('DELETE FROM user_api_key_usage WHERE key_id = ?1').bind(keyId),
    db.prepare('DELETE FROM user_api_keys WHERE id = ?1 AND uid = ?2').bind(keyId, uid),
  ]);

  if (actual.es_predeterminada === 1) {
    await db
      .prepare(
        `UPDATE user_api_keys SET es_predeterminada = 1
         WHERE id = (
           SELECT id FROM user_api_keys WHERE uid = ?1 ORDER BY created_at DESC LIMIT 1
         )`
      )
      .bind(uid)
      .run();
  }
}

export async function probarKeyUsuario(
  db: D1Database,
  secret: string,
  uid: string,
  keyId: string
): Promise<ApiKeyResumen> {
  const key = await resolverKeyParaEjecucion(db, secret, uid, keyId);
  try {
    await obtenerAdaptador(key.proveedor).validarKey(key.apiKey, key.modelo);
    await marcarEstadoKey(db, key.id, 'ok', null);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'No se pudo validar la clave.';
    const kind = (err as { kind?: string }).kind;
    const estado: EstadoSaludKey =
      kind === 'KEY_QUOTA_EXCEEDED'
        ? 'quota_exceeded'
        : kind === 'KEY_RATE_LIMITED'
          ? 'rate_limited'
          : 'invalid';
    await marcarEstadoKey(db, key.id, estado, msg);
    const resumen = await obtenerKeyResumen(db, uid, key.id);
    if (resumen) return resumen;
    throw err;
  }
  const resumen = await obtenerKeyResumen(db, uid, key.id);
  if (!resumen) throw new KeyRepoError(404, 'KEY_NOT_FOUND', 'La API ya no existe.');
  return resumen;
}

export async function resolverKeyParaEjecucion(
  db: D1Database,
  secret: string,
  uid: string,
  apiKeyId?: string
): Promise<KeyDescifrada> {
  await asegurarTablasKeys(db);
  const fila = apiKeyId
    ? await db
        .prepare(
          'SELECT id, uid, nombre, proveedor, modelo, ciphertext_b64, iv_b64, umbral_tokens_dia FROM user_api_keys WHERE id = ?1 AND uid = ?2'
        )
        .bind(apiKeyId, uid)
        .first<FilaKeySecreta>()
    : await db
        .prepare(
          'SELECT id, uid, nombre, proveedor, modelo, ciphertext_b64, iv_b64, umbral_tokens_dia FROM user_api_keys WHERE uid = ?1 ORDER BY es_predeterminada DESC, created_at DESC LIMIT 1'
        )
        .bind(uid)
        .first<FilaKeySecreta>();

  if (!fila) {
    if (apiKeyId) {
      throw new KeyRepoError(
        404,
        'KEY_NOT_FOUND',
        'La API seleccionada ya no existe. Elige otra o registra una en «Mis APIs de IA».'
      );
    }
    throw new KeyRepoError(
      412,
      'NO_API_KEY',
      'Aún no tienes ninguna API de IA registrada. Agrega tu propia API en «Mis APIs de IA».'
    );
  }

  if (!esProveedorValido(fila.proveedor)) {
    throw new KeyRepoError(400, 'INVALID_INPUT', 'El proveedor de esta API no es válido.');
  }

  const apiKey = await descifrarApiKey(fila.ciphertext_b64, fila.iv_b64, uid, secret);
  return {
    id: fila.id,
    nombre: fila.nombre,
    proveedor: fila.proveedor,
    modelo: fila.modelo,
    apiKey,
    umbralTokensDia: fila.umbral_tokens_dia ?? null,
  };
}

export async function registrarConsumoKey(
  db: D1Database,
  keyId: string,
  uso: UsoTokensProveedor,
  rateLimit?: RateLimitProveedor
): Promise<number> {
  await asegurarTablasKeys(db);
  const ahora = new Date();
  const hoy = diaActualUtc(ahora);
  const iso = ahora.toISOString();

  await db.batch([
    db
      .prepare(
        `INSERT INTO user_api_key_usage (key_id, day, llamadas, tokens_entrada, tokens_salida)
         VALUES (?1, ?2, 1, ?3, ?4)
         ON CONFLICT(key_id, day) DO UPDATE SET
           llamadas = llamadas + 1,
           tokens_entrada = tokens_entrada + ?3,
           tokens_salida = tokens_salida + ?4`
      )
      .bind(keyId, hoy, uso.entrada, uso.salida),
    db
      .prepare(
        `UPDATE user_api_keys
         SET last_used_at = ?2,
             ultimo_estado = 'ok',
             ultimo_error = NULL,
             ultimo_estado_at = NULL,
             ratelimit_restante_tokens = COALESCE(?3, ratelimit_restante_tokens),
             ratelimit_limite_tokens = COALESCE(?4, ratelimit_limite_tokens)
         WHERE id = ?1`
      )
      .bind(
        keyId,
        iso,
        rateLimit?.tokensRestantes ?? null,
        rateLimit?.tokensLimite ?? null
      ),
  ]);

  const row = await db
    .prepare('SELECT tokens_entrada, tokens_salida FROM user_api_key_usage WHERE key_id = ?1 AND day = ?2')
    .bind(keyId, hoy)
    .first<{ tokens_entrada: number; tokens_salida: number }>();
  return (Number(row?.tokens_entrada) || 0) + (Number(row?.tokens_salida) || 0);
}

export async function marcarEstadoKey(
  db: D1Database,
  keyId: string,
  estado: EstadoSaludKey,
  mensajeError: string | null
): Promise<void> {
  await asegurarTablasKeys(db);
  const iso = estado === 'ok' ? null : new Date().toISOString();
  await db
    .prepare(
      'UPDATE user_api_keys SET ultimo_estado = ?2, ultimo_error = ?3, ultimo_estado_at = ?4 WHERE id = ?1'
    )
    .bind(keyId, estado, mensajeError ? mensajeError.slice(0, 300) : null, iso)
    .run();
}
