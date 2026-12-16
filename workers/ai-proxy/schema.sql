-- Cuota diaria de IA por usuario.
-- Aplicar con:
--   npx wrangler d1 execute easyreq-ai-quota --remote --file schema.sql   (producción)
--   npx wrangler d1 execute easyreq-ai-quota --local  --file schema.sql   (desarrollo)
CREATE TABLE IF NOT EXISTS ai_usage (
  uid   TEXT    NOT NULL,
  day   TEXT    NOT NULL,          -- 'YYYY-MM-DD' (UTC)
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, day)
);

-- Corridas de generación iterativa de requerimientos (KAN-40).
-- Una corrida completa cuenta como 1 uso de ai_usage; aquí se cuentan sus llamadas a Gemini.
-- Es idempotente: se puede volver a ejecutar el archivo completo sobre una base existente.
CREATE TABLE IF NOT EXISTS ai_jobs (
  id         TEXT    PRIMARY KEY,   -- UUID que crea /generation/plan
  uid        TEXT    NOT NULL,      -- dueño del job (uid de Firebase)
  created_at TEXT    NOT NULL,      -- ISO 8601 (UTC)
  llamadas   INTEGER NOT NULL DEFAULT 0,
  con_resultado INTEGER NOT NULL DEFAULT 0   -- 1 cuando un lote de área terminó bien; solo esas cuentan para DAILY_JOB_LIMIT
);
CREATE INDEX IF NOT EXISTS idx_ai_jobs_uid_created ON ai_jobs (uid, created_at);

-- Límite global de la plataforma y registro de tokens (KAN-43).
CREATE TABLE IF NOT EXISTS ai_global (
  ventana  TEXT    PRIMARY KEY,         -- 'm:YYYY-MM-DDTHH:MM' (minuto) o 'd:YYYY-MM-DD' (día), en UTC
  llamadas INTEGER NOT NULL DEFAULT 0,  -- llamadas a Gemini de toda la plataforma en esa ventana
  tokens   INTEGER NOT NULL DEFAULT 0   -- tokens (entrada + salida) según usageMetadata
);

-- Registro diario de tokens y llamadas por usuario y tipo de llamada (ruta del Worker).
CREATE TABLE IF NOT EXISTS ai_uso_tokens (
  day            TEXT    NOT NULL,      -- 'YYYY-MM-DD' (UTC)
  uid            TEXT    NOT NULL,
  tipo           TEXT    NOT NULL,      -- p. ej. 'generate-single', 'generation/area'
  llamadas       INTEGER NOT NULL DEFAULT 0,
  tokens_entrada INTEGER NOT NULL DEFAULT 0,
  tokens_salida  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, uid, tipo)
);

-- Bóveda cifrada de API keys por usuario (BYOK multi-proveedor).
CREATE TABLE IF NOT EXISTS user_api_keys (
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
);
CREATE INDEX IF NOT EXISTS idx_user_api_keys_uid ON user_api_keys (uid, created_at);

CREATE TABLE IF NOT EXISTS user_api_key_usage (
  key_id         TEXT NOT NULL,
  day            TEXT NOT NULL,
  llamadas       INTEGER NOT NULL DEFAULT 0,
  tokens_entrada INTEGER NOT NULL DEFAULT 0,
  tokens_salida  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key_id, day)
);
