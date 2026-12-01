'use client';

import { useCallback, useEffect, useState } from 'react';
import { auth } from '../firebase';
import { useAuth } from '../firebase-auth-provider';

const AI_API_URL_POR_DEFECTO = 'https://easyreq-ai.easy-req.workers.dev';
const AI_API_URL = (process.env.NEXT_PUBLIC_AI_API_URL || AI_API_URL_POR_DEFECTO).replace(
  /\/+$/,
  ''
);

export type ProveedorIA = 'gemini' | 'openai' | 'anthropic';
export type EstadoSaludApiKey = 'ok' | 'rate_limited' | 'quota_exceeded' | 'invalid';

export interface InfoProveedorIA {
  id: ProveedorIA;
  nombre: string;
  modeloPorDefecto: string;
  modelosSugeridos: string[];
  soportaEmbeddings: boolean;
  soportaPdf: boolean;
  urlObtenerKey: string;
  nombreConsola: string;
  prefijoEjemplo: string;
}

export const CATALOGO_PROVEEDORES_CLIENTE: Record<ProveedorIA, InfoProveedorIA> = {
  gemini: {
    id: 'gemini',
    nombre: 'Google Gemini',
    modeloPorDefecto: 'gemini-3.5-flash-lite',
    modelosSugeridos: [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ],
    soportaEmbeddings: true,
    soportaPdf: true,
    urlObtenerKey: 'https://aistudio.google.com/apikey',
    nombreConsola: 'Google AI Studio',
    prefijoEjemplo: 'AIza...',
  },
  openai: {
    id: 'openai',
    nombre: 'OpenAI',
    modeloPorDefecto: 'gpt-4.1-mini',
    modelosSugeridos: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'],
    soportaEmbeddings: true,
    soportaPdf: true,
    urlObtenerKey: 'https://platform.openai.com/api-keys',
    nombreConsola: 'OpenAI Platform',
    prefijoEjemplo: 'sk-proj-...',
  },
  anthropic: {
    id: 'anthropic',
    nombre: 'Anthropic (Claude)',
    modeloPorDefecto: 'claude-sonnet-4-5',
    modelosSugeridos: [
      'claude-sonnet-4-5',
      'claude-haiku-4-5',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    soportaEmbeddings: false,
    soportaPdf: true,
    urlObtenerKey: 'https://console.anthropic.com/settings/keys',
    nombreConsola: 'Anthropic Console',
    prefijoEjemplo: 'sk-ant-...',
  },
};

export interface ApiKeyUsuario {
  id: string;
  nombre: string;
  proveedor: ProveedorIA;
  modelo: string;
  mascara: string;
  es_predeterminada: boolean;
  umbral_tokens_dia: number | null;
  ultimo_estado: EstadoSaludApiKey;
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

export interface CrearApiKeyInput {
  nombre: string;
  proveedor: ProveedorIA;
  modelo?: string;
  apiKey: string;
  esPredeterminada?: boolean;
  umbralTokensDia?: number | null;
}

export interface ActualizarApiKeyInput {
  nombre?: string;
  modelo?: string;
  apiKey?: string;
  esPredeterminada?: boolean;
  umbralTokensDia?: number | null;
}

export interface MetaUsoKey {
  apiKeyId: string;
  tokensUsados: number;
  tokensHoy: number;
  umbralTokensDia: number | null;
  rateLimit: {
    tokensRestantes?: number;
    tokensLimite?: number;
  } | null;
}

export type NivelAlertaKey = 'ok' | 'advertencia' | 'agotada' | 'invalida';

export interface AlertaConsumoKey {
  nivel: NivelAlertaKey;
  titulo: string;
  detalle?: string;
  porcentajeUmbral?: number;
}

export function calcularAlertaConsumoKey(key: ApiKeyUsuario): AlertaConsumoKey {
  if (key.ultimo_estado === 'invalid') {
    return {
      nivel: 'invalida',
      titulo: 'Clave inválida o revocada',
      detalle:
        key.ultimo_error ||
        'El proveedor rechazó esta clave. Edítala con una clave válida o elige otra.',
    };
  }
  if (key.ultimo_estado === 'quota_exceeded') {
    return {
      nivel: 'agotada',
      titulo: 'Cuota o saldo agotado',
      detalle:
        key.ultimo_error ||
        'Esta API alcanzó el límite de tokens o créditos de tu cuenta. Cambia a otra API para continuar.',
    };
  }
  if (key.ultimo_estado === 'rate_limited') {
    return {
      nivel: 'advertencia',
      titulo: 'Límite por minuto alcanzado',
      detalle:
        key.ultimo_error ||
        'Tu API alcanzó el tope de peticiones por minuto. Espera unos segundos o cambia a otra API.',
    };
  }
  if (
    key.ratelimit_limite_tokens &&
    key.ratelimit_restante_tokens !== null &&
    key.ratelimit_restante_tokens <= key.ratelimit_limite_tokens * 0.1
  ) {
    return {
      nivel: 'advertencia',
      titulo: 'Pocas reservas de tokens por minuto',
      detalle: `Quedan ${formatearTokens(key.ratelimit_restante_tokens)} de ${formatearTokens(
        key.ratelimit_limite_tokens
      )} tokens disponibles en la ventana actual del proveedor.`,
    };
  }
  if (key.umbral_tokens_dia && key.umbral_tokens_dia > 0) {
    const pct = Math.round((key.tokens_hoy / key.umbral_tokens_dia) * 100);
    if (pct >= 100) {
      return {
        nivel: 'agotada',
        titulo: `Umbral diario alcanzado (${pct}%)`,
        detalle: `Llevas ${formatearTokens(key.tokens_hoy)} tokens hoy frente a tu aviso de ${formatearTokens(
          key.umbral_tokens_dia
        )}. Tu proveedor podría limitar próximas llamadas.`,
        porcentajeUmbral: pct,
      };
    }
    if (pct >= 80) {
      return {
        nivel: 'advertencia',
        titulo: `Cerca de tu umbral diario (${pct}%)`,
        detalle: `Llevas ${formatearTokens(key.tokens_hoy)} de ${formatearTokens(
          key.umbral_tokens_dia
        )} tokens estimados para hoy.`,
        porcentajeUmbral: pct,
      };
    }
    return { nivel: 'ok', titulo: 'Disponible', porcentajeUmbral: pct };
  }
  return { nivel: 'ok', titulo: 'Disponible' };
}

export function formatearTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n));
}

// ---------------------------------------------------------------------------
// Estado compartido en memoria + sincronización entre pestañas/componentes
// ---------------------------------------------------------------------------

const EVENTO_KEYS_CAMBIARON = 'easyreq:ai-keys-changed';
const CLAVE_SELECCIONADA_SESSION = 'easyreq:ai-key-seleccionada';

let cacheKeys: ApiKeyUsuario[] = [];
let cacheUid: string | null = null;
let cacheProveedores: Record<ProveedorIA, InfoProveedorIA> = CATALOGO_PROVEEDORES_CLIENTE;

function emitirCambioKeys() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EVENTO_KEYS_CAMBIARON));
  }
}

async function fetchWorkerKeys<T>(path: string, init: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para administrar tus APIs.');
  }
  const token = await user.getIdToken();
  const res = await fetch(`${AI_API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  const payload = (await res.json().catch(() => null)) as
    | { data?: T; error?: { code?: string; message?: string } }
    | null;
  if (!res.ok) {
    throw new Error(payload?.error?.message || 'No se pudo completar la operación con tus APIs.');
  }
  return payload?.data as T;
}

export async function listarMisApiKeys(forzar = false): Promise<ApiKeyUsuario[]> {
  const uid = auth.currentUser?.uid ?? null;
  if (!uid) {
    cacheKeys = [];
    cacheUid = null;
    return [];
  }
  if (!forzar && cacheUid === uid && cacheKeys.length > 0) {
    return cacheKeys;
  }
  const res = await fetchWorkerKeys<{
    keys: ApiKeyUsuario[];
    proveedores?: Record<ProveedorIA, InfoProveedorIA>;
  }>('/keys', { method: 'GET' });
  cacheUid = uid;
  cacheKeys = Array.isArray(res?.keys) ? res.keys : [];
  if (res?.proveedores) cacheProveedores = res.proveedores;
  emitirCambioKeys();
  return cacheKeys;
}

export async function crearMiApiKey(input: CrearApiKeyInput): Promise<ApiKeyUsuario> {
  const creada = await fetchWorkerKeys<ApiKeyUsuario>('/keys', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  await listarMisApiKeys(true);
  return creada;
}

export async function actualizarMiApiKey(
  id: string,
  patch: ActualizarApiKeyInput
): Promise<ApiKeyUsuario> {
  const actualizada = await fetchWorkerKeys<ApiKeyUsuario>(`/keys/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  await listarMisApiKeys(true);
  return actualizada;
}

export async function eliminarMiApiKey(id: string): Promise<void> {
  await fetchWorkerKeys<{ eliminado: boolean }>(`/keys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await listarMisApiKeys(true);
}

export async function probarMiApiKey(id: string): Promise<ApiKeyUsuario> {
  const probada = await fetchWorkerKeys<ApiKeyUsuario>(`/keys/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  await listarMisApiKeys(true);
  return probada;
}

/**
 * Actualiza en memoria los tokens y estado de salud de una API tras una respuesta
 * del Worker, sin requerir un viaje adicional de red.
 */
export function actualizarMetricasLocalesKey(meta: MetaUsoKey): void {
  if (!meta?.apiKeyId || cacheKeys.length === 0) return;
  cacheKeys = cacheKeys.map((k) =>
    k.id === meta.apiKeyId
      ? {
          ...k,
          llamadas_hoy: k.llamadas_hoy + 1,
          tokens_hoy: meta.tokensHoy || k.tokens_hoy + meta.tokensUsados,
          ultimo_estado: 'ok',
          ultimo_error: null,
          ultimo_estado_at: null,
          ratelimit_restante_tokens:
            meta.rateLimit?.tokensRestantes ?? k.ratelimit_restante_tokens,
          ratelimit_limite_tokens: meta.rateLimit?.tokensLimite ?? k.ratelimit_limite_tokens,
          last_used_at: new Date().toISOString(),
        }
      : k
  );
  emitirCambioKeys();
}

export function registrarFalloLocalKey(
  apiKeyId: string | undefined,
  estado: EstadoSaludApiKey,
  mensaje: string
): void {
  if (!apiKeyId || cacheKeys.length === 0) return;
  cacheKeys = cacheKeys.map((k) =>
    k.id === apiKeyId
      ? {
          ...k,
          ultimo_estado: estado,
          ultimo_error: mensaje,
          ultimo_estado_at: new Date().toISOString(),
        }
      : k
  );
  emitirCambioKeys();
}

function leerSeleccionGuardada(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(CLAVE_SELECCIONADA_SESSION);
  } catch {
    return null;
  }
}

function guardarSeleccion(id: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.sessionStorage.setItem(CLAVE_SELECCIONADA_SESSION, id);
    else window.sessionStorage.removeItem(CLAVE_SELECCIONADA_SESSION);
  } catch {
    // Modo privado sin storage
  }
}

function elegirKeyActiva(keys: ApiKeyUsuario[], candidata: string | null): string | null {
  if (keys.length === 0) return null;
  if (candidata && keys.some((k) => k.id === candidata)) return candidata;
  const predeterminada = keys.find((k) => k.es_predeterminada);
  return (predeterminada ?? keys[0]).id;
}

/**
 * Hook reactivo compartido entre `UserMenu`, `ModalMisApis`, `SelectorApiIA` y `requerimientos`.
 */
export function useMisApisIA() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  const [keys, setKeys] = useState<ApiKeyUsuario[]>(() =>
    uid && cacheUid === uid ? cacheKeys : []
  );
  const [proveedores, setProveedores] = useState<Record<ProveedorIA, InfoProveedorIA>>(
    () => cacheProveedores
  );
  const [loading, setLoading] = useState<boolean>(Boolean(uid) && cacheUid !== uid);
  const [error, setError] = useState<string | null>(null);
  const [keySeleccionadaId, setKeySeleccionadaId] = useState<string | null>(() =>
    elegirKeyActiva(uid && cacheUid === uid ? cacheKeys : [], leerSeleccionGuardada())
  );

  const recargar = useCallback(
    async (forzar = true) => {
      if (!uid) {
        setKeys([]);
        setKeySeleccionadaId(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const lista = await listarMisApiKeys(forzar);
        setKeys(lista);
        setProveedores(cacheProveedores);
        setKeySeleccionadaId((prev) => {
          const siguiente = elegirKeyActiva(lista, prev ?? leerSeleccionGuardada());
          guardarSeleccion(siguiente);
          return siguiente;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudieron cargar tus APIs.');
      } finally {
        setLoading(false);
      }
    },
    [uid]
  );

  useEffect(() => {
    void recargar(cacheUid !== uid);
  }, [uid, recargar]);

  useEffect(() => {
    const alCambiar = () => {
      if (cacheUid !== uid) return;
      setKeys(cacheKeys);
      setProveedores(cacheProveedores);
      setKeySeleccionadaId((prev) => elegirKeyActiva(cacheKeys, prev ?? leerSeleccionGuardada()));
    };
    window.addEventListener(EVENTO_KEYS_CAMBIARON, alCambiar);
    return () => window.removeEventListener(EVENTO_KEYS_CAMBIARON, alCambiar);
  }, [uid]);

  const seleccionarKey = useCallback((id: string | null) => {
    setKeySeleccionadaId(id);
    guardarSeleccion(id);
  }, []);

  const keySeleccionada = keys.find((k) => k.id === keySeleccionadaId) ?? null;

  const crear = useCallback(
    async (input: CrearApiKeyInput) => {
      const nueva = await crearMiApiKey(input);
      seleccionarKey(nueva.id);
      return nueva;
    },
    [seleccionarKey]
  );

  return {
    keys,
    proveedores,
    loading,
    error,
    keySeleccionadaId,
    keySeleccionada,
    seleccionarKey,
    recargar,
    crear,
    actualizar: actualizarMiApiKey,
    eliminar: eliminarMiApiKey,
    probar: probarMiApiKey,
  };
}
