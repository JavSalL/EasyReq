import { type Env, HttpError, json, leerJsonBody } from '../http';
import {
  actualizarKeyUsuario,
  crearKeyUsuario,
  eliminarKeyUsuario,
  listarKeysUsuario,
  probarKeyUsuario,
} from '../keys';
import { CATALOGO_PROVEEDORES } from '../providers';

/**
 * Enrutador CRUD y de prueba en vivo para las API keys BYOK del usuario (`/keys`).
 */
export async function manejarRutasKeys(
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
