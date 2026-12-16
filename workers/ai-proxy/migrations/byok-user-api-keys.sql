-- Migración BYOK: bóveda cifrada de API keys por usuario y medidor de consumo diario.
-- Aplicar con:
--   npx wrangler d1 execute easyreq-ai-quota --remote --file migrations/byok-user-api-keys.sql
--   npx wrangler d1 execute easyreq-ai-quota --local  --file migrations/byok-user-api-keys.sql
CREATE TABLE IF NOT EXISTS user_api_keys (
  id                        TEXT PRIMARY KEY,          -- UUID
  uid                       TEXT NOT NULL,             -- Firebase UID dueño de la key
  nombre                    TEXT NOT NULL,             -- Etiqueta elegida por el usuario (máx 60 chars)
  proveedor                 TEXT NOT NULL,             -- 'gemini' | 'openai' | 'anthropic'
  modelo                    TEXT NOT NULL,             -- Ej. 'gemini-2.5-flash', 'gpt-4.1-mini', 'claude-sonnet-4-5'
  mascara                   TEXT NOT NULL,             -- Ej. 'AIza••••7x9Q'
  ciphertext_b64            TEXT NOT NULL,             -- Clave cifrada con AES-256-GCM
  iv_b64                    TEXT NOT NULL,             -- IV aleatorio de 12 bytes en base64
  es_predeterminada         INTEGER NOT NULL DEFAULT 0,-- 1 = predeterminada del usuario
  umbral_tokens_dia         INTEGER,                   -- Opcional: aviso preventivo diario
  ultimo_estado             TEXT NOT NULL DEFAULT 'ok',-- 'ok' | 'rate_limited' | 'quota_exceeded' | 'invalid'
  ultimo_error              TEXT,                      -- Mensaje legible del último problema
  ultimo_estado_at          TEXT,                      -- ISO UTC
  ratelimit_restante_tokens INTEGER,                   -- Reportado por cabeceras de OpenAI/Anthropic
  ratelimit_limite_tokens   INTEGER,
  created_at                TEXT NOT NULL,
  last_used_at              TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_api_keys_uid ON user_api_keys (uid, created_at);

CREATE TABLE IF NOT EXISTS user_api_key_usage (
  key_id         TEXT NOT NULL,
  day            TEXT NOT NULL,                  -- 'YYYY-MM-DD' UTC
  llamadas       INTEGER NOT NULL DEFAULT 0,
  tokens_entrada INTEGER NOT NULL DEFAULT 0,
  tokens_salida  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key_id, day)
);
