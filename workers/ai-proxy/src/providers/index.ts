import { AnthropicAdapter } from './anthropic';
import { GeminiAdapter } from './gemini';
import { OpenAIAdapter } from './openai';
import type {
  AIProviderAdapter,
  OpcionesLlamadaProveedor,
  ProveedorIA,
  RespuestaProveedor,
} from './types';

export * from './types';
export * from './schema';

const ADAPTADORES: Record<ProveedorIA, AIProviderAdapter> = {
  gemini: new GeminiAdapter(),
  openai: new OpenAIAdapter(),
  anthropic: new AnthropicAdapter(),
};

export function esProveedorValido(valor: unknown): valor is ProveedorIA {
  return valor === 'gemini' || valor === 'openai' || valor === 'anthropic';
}

export function obtenerAdaptador(proveedor: ProveedorIA): AIProviderAdapter {
  return ADAPTADORES[proveedor];
}

function esJsonCompleto(texto: string): boolean {
  const limpio = texto.replace(/```(?:json)?\s*|\s*```/gi, '').trim();
  if (!limpio) return false;
  try {
    JSON.parse(limpio);
    return true;
  } catch {
    return false;
  }
}

export interface CallbackUsoProveedor {
  (respuesta: RespuestaProveedor): void | Promise<void>;
}

/**
 * Ejecuta una petición de generación con el adaptador del proveedor elegido.
 * Si se espera JSON y llega cortado por `MAX_TOKENS` o malformado, realiza un reintento
 * pidiendo una versión más concisa.
 */
export async function ejecutarConProveedor(
  proveedor: ProveedorIA,
  apiKey: string,
  modelo: string,
  prompt: string,
  opciones: OpcionesLlamadaProveedor = {},
  alUsar?: CallbackUsoProveedor
): Promise<string> {
  const adaptador = obtenerAdaptador(proveedor);
  const responseMimeType = opciones.responseMimeType ?? 'application/json';

  const primera = await adaptador.generar(prompt, apiKey, modelo, opciones);
  await alUsar?.(primera);

  if (responseMimeType === 'text/plain') {
    return primera.texto;
  }

  if (primera.finishReason !== 'MAX_TOKENS' && esJsonCompleto(primera.texto)) {
    return primera.texto;
  }

  const segunda = await adaptador.generar(
    `${prompt}\n\nIMPORTANTE: tu respuesta anterior llegó incompleta. Responde SOLO con el JSON pedido, completo y bien cerrado; si no cabe, devuelve menos elementos.`,
    apiKey,
    modelo,
    opciones
  );
  await alUsar?.(segunda);

  return segunda.texto;
}
