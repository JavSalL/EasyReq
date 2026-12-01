import { getBearerToken, verifyFirebaseToken } from './auth';
import { CryptoConfigError } from './crypto';
import { corsHeaders, type Env, HttpError, json, leerJsonBody, optionalText } from './http';
import { KeyRepoError, resolverKeyParaEjecucion } from './keys';
import { ProviderApiError } from './providers';
import { type ContextoIA, ejecutarConJob, ROUTES } from './routes/generation';
import { manejarRutasKeys } from './routes/keys';

export type { Env } from './http';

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
