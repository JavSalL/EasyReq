/**
 * Contratos comunes e información de catálogo para proveedores de IA (patrón Adapter).
 */

export type ProveedorIA = 'gemini' | 'openai' | 'anthropic';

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

export const CATALOGO_PROVEEDORES: Record<ProveedorIA, InfoProveedorIA> = {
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
    modelosSugeridos: [
      'gpt-4.1-mini',
      'gpt-4.1',
      'gpt-4o-mini',
      'gpt-4o',
    ],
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

export type TipoErrorProveedor =
  | 'KEY_INVALID'
  | 'KEY_RATE_LIMITED'
  | 'KEY_QUOTA_EXCEEDED'
  | 'MODEL_NOT_FOUND'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_REQUEST';

/** Error normalizado lanzado por cualquier adaptador de proveedor. */
export class ProviderApiError extends Error {
  constructor(
    public kind: TipoErrorProveedor,
    message: string,
    public retryAfter?: number
  ) {
    super(message);
    this.name = 'ProviderApiError';
  }
}

export interface UsoTokensProveedor {
  entrada: number;
  salida: number;
  total: number;
}

export interface RateLimitProveedor {
  tokensRestantes?: number;
  tokensLimite?: number;
  peticionesRestantes?: number;
  peticionesLimite?: number;
}

export interface OpcionesLlamadaProveedor {
  temperature?: number;
  responseMimeType?: 'application/json' | 'text/plain';
  inlineData?: { mimeType: string; data: string };
  maxOutputTokens?: number;
  responseSchema?: Record<string, unknown>;
}

export interface RespuestaProveedor {
  texto: string;
  finishReason?: 'STOP' | 'MAX_TOKENS' | 'OTHER';
  uso: UsoTokensProveedor;
  rateLimit?: RateLimitProveedor;
}

export interface AIProviderAdapter {
  readonly id: ProveedorIA;
  readonly soportaEmbeddings: boolean;
  validarKey(apiKey: string, modelo?: string): Promise<void>;
  generar(
    prompt: string,
    apiKey: string,
    modelo: string,
    opciones?: OpcionesLlamadaProveedor
  ): Promise<RespuestaProveedor>;
  embedir?(textos: string[], apiKey: string): Promise<number[][]>;
}
