// ---------------------------------------------------------------------------
// Corridas de generación iterativa (KAN-40)
// ---------------------------------------------------------------------------
// El plan crea un job en D1 y los pasos siguientes presentan su id;
// cada paso cuenta 1 llamada con un tope de seguridad por job.

/** Un job deja de valer pasado este tiempo: una corrida real dura minutos, no horas. */
const VIGENCIA_JOB_MS = 6 * 60 * 60 * 1000;

/**
 * La tabla de corridas se crea sola la primera vez que hace falta (una vez por instancia del
 * Worker). Así desplegar no exige permisos de administración de D1 para aplicar la migración; las
 * sentencias son idempotentes y coinciden con migrations/kan-40-ai-jobs.sql.
 */
let tablaJobs: Promise<void> | null = null;
function asegurarTablaJobs(db: D1Database): Promise<void> {
  tablaJobs ??= db
    .batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS ai_jobs (
           id TEXT PRIMARY KEY,
           uid TEXT NOT NULL,
           created_at TEXT NOT NULL,
           llamadas INTEGER NOT NULL DEFAULT 0,
           con_resultado INTEGER NOT NULL DEFAULT 0
         )`
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_jobs_uid_created ON ai_jobs (uid, created_at)'),
    ])
    .then(() => undefined)
    .catch((err) => {
      // Si falla, la próxima petición lo vuelve a intentar.
      tablaJobs = null;
      throw err;
    });
  return tablaJobs;
}

/**
 * Crea un job para la corrida iterativa del usuario (modo BYOK sin límite diario).
 */
export async function crearJob(db: D1Database, uid: string): Promise<string | null> {
  await asegurarTablaJobs(db);
  const id = crypto.randomUUID();
  const ahora = new Date().toISOString();
  const resultado = await db
    .prepare('INSERT INTO ai_jobs (id, uid, created_at, llamadas) VALUES (?1, ?2, ?3, 1)')
    .bind(id, uid, ahora)
    .run();

  // Limpieza de jobs viejos (no hace falta esperar a que termine para responder).
  if (resultado.meta.changes > 0) {
    const limite = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('DELETE FROM ai_jobs WHERE created_at < ?1').bind(limite).run().catch(() => {});
  }
  return resultado.meta.changes > 0 ? id : null;
}

/** Marca que la corrida ya generó requerimientos. */
export async function marcarJobConResultado(db: D1Database, id: string): Promise<void> {
  await db.prepare('UPDATE ai_jobs SET con_resultado = 1 WHERE id = ?1 AND con_resultado = 0').bind(id).run();
}

/** Borra un job que no llegó a usarse (p. ej. el plan no era válido). */
export async function borrarJob(db: D1Database, id: string, uid: string): Promise<void> {
  await db.prepare('DELETE FROM ai_jobs WHERE id = ?1 AND uid = ?2').bind(id, uid).run();
}

export type ResultadoJob =
  | { ok: true; llamadas: number }
  | { ok: false; motivo: 'INVALIDO' | 'AGOTADO' };

/**
 * Cuenta una llamada más en el job. Solo vale el job del mismo usuario, vigente y por debajo del
 * tope; el incremento y la comprobación son la misma sentencia.
 */
export async function consumirLlamadaJob(db: D1Database, id: string, uid: string, maxLlamadas: number): Promise<ResultadoJob> {
  await asegurarTablaJobs(db);
  const vigenteDesde = new Date(Date.now() - VIGENCIA_JOB_MS).toISOString();
  const fila = await db
    .prepare(
      `UPDATE ai_jobs SET llamadas = llamadas + 1
       WHERE id = ?1 AND uid = ?2 AND created_at >= ?3 AND llamadas < ?4
       RETURNING llamadas`
    )
    .bind(id, uid, vigenteDesde, maxLlamadas)
    .first<{ llamadas: number }>();
  if (fila) return { ok: true, llamadas: fila.llamadas };

  // No se actualizó: o el job no es suyo / caducó, o ya gastó todas sus llamadas.
  const existe = await db
    .prepare('SELECT llamadas FROM ai_jobs WHERE id = ?1 AND uid = ?2 AND created_at >= ?3')
    .bind(id, uid, vigenteDesde)
    .first<{ llamadas: number }>();
  return { ok: false, motivo: existe ? 'AGOTADO' : 'INVALIDO' };
}
