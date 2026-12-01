# AI Proxy Backend BYOK Multi-Proveedor (Cloudflare Workers)

## Arquitectura Actual (BYOK: Bring Your Own Key)

EasyReq ya **no utiliza una API key compartida de plataforma** ni cuotas diarias globales por usuario. Cada usuario registra sus propias llaves de API (**Google Gemini**, **OpenAI** o **Anthropic Claude**) desde su perfil (`Mis APIs de IA`) y selecciona cuál usar directamente al generar requerimientos.

### Principios de seguridad y flujo
1. **Cero exposición en el cliente (`zero-exposure vault`)**: las llaves solo viajan por HTTPS al crearlas/actualizarlas/probarlas y nunca se devuelven al navegador. En el cliente solo existe el `id`, nombre descriptivo, proveedor, modelo, máscara (`AIza••••7x9Q`) y métricas de consumo.
2. **Cifrado en reposo**: las llaves se cifran con **AES-256-GCM** usando el secreto `API_KEYS_SECRET` del Worker y el `uid` de Firebase como *Additional Authenticated Data* (AAD), vinculando criptográficamente cada secreto a su dueño.
3. **Autenticación y antispam**: el frontend envía el JWT de Firebase (`Authorization: Bearer <token>`), que el Worker verifica con `jose` y las JWKS públicas de Google. El Rate Limiter por usuario actúa únicamente como protección anti-abuso del Worker (`120 req/60s`).
4. **Prompts server-side y adaptadores por proveedor**: los system prompts y esquemas estructurados viven en `src/prompts.ts`. La capa `src/providers/` adapta cada llamada al protocolo nativo de Gemini, OpenAI (`json_schema` estricto) o Anthropic (`tool_use` forzado), traduciendo errores específicos de la cuenta del usuario (`KEY_INVALID`, `KEY_RATE_LIMITED`, `KEY_QUOTA_EXCEEDED`, `MODEL_NOT_FOUND`).

---

## Estructura de `workers/ai-proxy/`

### Código Fuente (`src/`)
- `src/index.ts`: Router principal (CORS, JWT Firebase, rutas `/keys` y rutas de generación/extracción/evaluación), logging de uso y mapeo de errores BYOK.
- `src/auth.ts`: Verificación JWT de Firebase Auth sin `firebase-admin`.
- `src/crypto.ts`: Cifrado/descifrado AES-256-GCM con `uid` como AAD y enmascarado seguro.
- `src/keys.ts`: CRUD en D1 (`user_api_keys` y `user_api_key_usage`), validación en vivo al guardar/probar, resolución de llave para ejecución y registro de tokens reales consumidos al día.
- `src/providers/`:
  - `types.ts`: Catálogo oficial de proveedores y modelos (`CATALOGO_PROVEEDORES`), errores tipados (`ProviderApiError`) e interfaz `AIProviderAdapter`.
  - `schema.ts`: Conversión de esquemas internos a JSON Schema estándar / OpenAI `strict: true` y normalización de raíces tipo array.
  - `gemini.ts`, `openai.ts`, `anthropic.ts`, `index.ts`: Adaptadores por proveedor y reintento ante truncamiento o JSON inválido.
- `src/prompts.ts`: Prompts y esquemas JSON para generación simple, masiva, iterativa, PDF y evaluación.
- `src/quota.ts`: Persistencia de trabajos iterativos (`ai_jobs`) con tope de seguridad por corrida (`60` llamadas) y caducidad de 6 h.
- `src/gemini.ts`: Cliente REST base de Google Gemini (conservado también para el script local `scripts/probar-ia.mts`).

### Configuración y Base de Datos
- `wrangler.jsonc`: Define la base D1 (`binding: "DB"`), el limitador anti-abuso `USER_LIMITER` y documenta el secreto `API_KEYS_SECRET`.
- `schema.sql` / `migrations/byok-user-api-keys.sql`: Tablas `user_api_keys` y `user_api_key_usage` (más `ai_jobs` y `ai_uso_tokens`).

---

## Despliegue y Migración

1. Configurar el secreto maestro de cifrado (32+ bytes aleatorios recomendados, nunca en `.env.local` ni en git):
   ```bash
   cd workers/ai-proxy
   npx wrangler secret put API_KEYS_SECRET
   ```
   Para desarrollo local, agregar `API_KEYS_SECRET="clave-local-de-desarrollo-..."` en `.dev.vars`.

2. Aplicar la migración D1 de tablas BYOK:
   ```bash
   # Local
   npm run db:init:local
   # Producción
   npx wrangler d1 execute easyreq-ai-quota --remote --file migrations/byok-user-api-keys.sql
   ```

3. Desplegar el Worker:
   ```bash
   npx wrangler deploy
   ```

En el frontend (`.env.local` / Firebase Hosting), solo se necesita:
```env
NEXT_PUBLIC_AI_API_URL=https://easyreq-ai.easy-req.workers.dev
```

---

## Rutas del Worker

### Administración de llaves BYOK
- `GET /keys` — Lista las llaves del usuario (solo metadatos, máscara y consumo del día) + catálogo de proveedores/modelos.
- `POST /keys` — Valida en vivo una nueva API key, la cifra y la guarda en D1.
- `PATCH /keys/:id` — Actualiza nombre, modelo, umbral de alerta diaria, estado predeterminado o rota la llave.
- `DELETE /keys/:id` — Elimina la llave del usuario.
- `POST /keys/:id/test` — Ejecuta una prueba en vivo contra el proveedor y actualiza su estado de salud.

### Endpoints de IA (aceptan `apiKeyId` opcional; si se omite, usan la predeterminada)
- `POST /generate-single`
- `POST /generate-bulk`
- `POST /evaluate`
- `POST /extract-pdf`
- `POST /generation/plan`
- `POST /generation/area`
- `POST /generation/cobertura`
- `POST /generation/embed` (usa embeddings de Gemini u OpenAI; para proveedores sin embeddings como Anthropic devuelve `{ duplicados: [] }` y se mantiene la deduplicación léxica del cliente)
