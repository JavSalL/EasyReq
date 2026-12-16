import {
  aJsonSchemaEstandar,
  envolverRaizEnObjetoSiEsArray,
  normalizarSalidaDesdeSchema,
} from './schema';
import {
  type AIProviderAdapter,
  type OpcionesLlamadaProveedor,
  ProviderApiError,
  type RateLimitProveedor,
  type RespuestaProveedor,
} from './types';

const ANTHROPIC_VERSION = '2023-06-01';

function enteroHeader(headers: Headers, nombre: string): number | undefined {
  const v = headers.get(nombre);
  if (!v) return undefined;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function extraerRateLimit(headers: Headers): RateLimitProveedor | undefined {
  const tokensRestantes = enteroHeader(headers, 'anthropic-ratelimit-tokens-remaining');
  const tokensLimite = enteroHeader(headers, 'anthropic-ratelimit-tokens-limit');
  const peticionesRestantes = enteroHeader(headers, 'anthropic-ratelimit-requests-remaining');
  const peticionesLimite = enteroHeader(headers, 'anthropic-ratelimit-requests-limit');
  if (
    tokensRestantes === undefined &&
    tokensLimite === undefined &&
    peticionesRestantes === undefined &&
    peticionesLimite === undefined
  ) {
    return undefined;
  }
  return { tokensRestantes, tokensLimite, peticionesRestantes, peticionesLimite };
}

function clasificarErrorAnthropic(
  status: number,
  detail: string,
  headers: Headers,
  modelo?: string
): ProviderApiError {
  let type = '';
  let message = '';
  try {
    const parsed = JSON.parse(detail) as { error?: { type?: string; message?: string } };
    type = (parsed?.error?.type ?? '').toLowerCase();
    message = (parsed?.error?.message ?? '').toLowerCase();
  } catch {
    message = detail.toLowerCase();
  }

  if (status === 401 || status === 403 || type === 'authentication_error' || type === 'permission_error') {
    return new ProviderApiError(
      'KEY_INVALID',
      'Tu API key de Anthropic (Claude) es inválida, expiró o no tiene permisos.'
    );
  }

  if (status === 400 && (message.includes('credit balance') || message.includes('billing'))) {
    return new ProviderApiError(
      'KEY_QUOTA_EXCEEDED',
      'El saldo de créditos de tu cuenta de Anthropic se agotó. Recarga créditos en Anthropic Console o usa otra API.'
    );
  }

  if (status === 404 || type === 'not_found_error') {
    const sufijo = modelo ? ` «${modelo}»` : '';
    return new ProviderApiError(
      'MODEL_NOT_FOUND',
      `El modelo de Claude${sufijo} no está disponible para tu API key. Edita tu API en «Mis APIs de IA» y elige otro modelo.`
    );
  }

  if (status === 429) {
    if (message.includes('daily') || message.includes('monthly') || message.includes('spend limit')) {
      return new ProviderApiError(
        'KEY_QUOTA_EXCEEDED',
        'Tu cuenta de Anthropic alcanzó su límite de consumo configurado. Cambia a otra API o revisa tu límite en Anthropic Console.'
      );
    }
    const retry = Number.parseInt(headers.get('retry-after') ?? '', 10);
    const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : 30;
    return new ProviderApiError(
      'KEY_RATE_LIMITED',
      `Tu API de Anthropic (Claude) alcanzó su límite por minuto. Espera ${retryAfter}s para continuar.`,
      retryAfter
    );
  }

  if (status >= 400 && status < 500) {
    return new ProviderApiError(
      'INVALID_REQUEST',
      'Anthropic rechazó la petición porque el texto o PDF excede los límites admitidos.'
    );
  }

  return new ProviderApiError(
    'PROVIDER_UNAVAILABLE',
    'Anthropic (Claude) no está disponible en este momento. Inténtalo de nuevo.'
  );
}

export class AnthropicAdapter implements AIProviderAdapter {
  readonly id = 'anthropic' as const;
  readonly soportaEmbeddings = false;

  async validarKey(apiKey: string, modelo?: string): Promise<void> {
    const url = modelo
      ? `https://api.anthropic.com/v1/models/${encodeURIComponent(modelo)}`
      : 'https://api.anthropic.com/v1/models?limit=1';
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw clasificarErrorAnthropic(res.status, detail, res.headers, modelo);
    }
  }

  async generar(
    prompt: string,
    apiKey: string,
    modelo: string,
    opciones: OpcionesLlamadaProveedor = {}
  ): Promise<RespuestaProveedor> {
    const responseMimeType = opciones.responseMimeType ?? 'application/json';
    const content: Array<Record<string, unknown>> = [];

    if (opciones.inlineData) {
      content.push({
        type: 'document',
        source: {
          type: 'base64',
          media_type: opciones.inlineData.mimeType,
          data: opciones.inlineData.data,
        },
      });
    }
    content.push({ type: 'text', text: prompt });

    const body: Record<string, unknown> = {
      model: modelo,
      max_tokens: opciones.maxOutputTokens ?? 8192,
      temperature: Math.min(1, Math.max(0, opciones.temperature ?? 0.2)),
      messages: [{ role: 'user', content }],
    };

    let envuelto = false;
    if (responseMimeType === 'application/json' && opciones.responseSchema) {
      const wrapped = envolverRaizEnObjetoSiEsArray(opciones.responseSchema);
      envuelto = wrapped.envuelto;
      const jsonSchema = aJsonSchemaEstandar(wrapped.schema);
      body.tools = [
        {
          name: 'structured_output',
          description: 'Devuelve la respuesta estructurada siguiendo estrictamente el esquema solicitado.',
          input_schema: jsonSchema,
        },
      ];
      body.tool_choice = { type: 'tool', name: 'structured_output' };
    } else if (responseMimeType === 'application/json') {
      body.system = 'Responde únicamente con JSON válido, sin explicaciones ni texto adicional.';
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw clasificarErrorAnthropic(res.status, detail, res.headers, modelo);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string; name?: string; input?: unknown }>;
      stop_reason?: string | null;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    let texto = '';
    const toolUse = (data.content ?? []).find((c) => c.type === 'tool_use' && c.name === 'structured_output');
    if (toolUse && toolUse.input !== undefined && opciones.responseSchema) {
      const normalizado = normalizarSalidaDesdeSchema(toolUse.input, opciones.responseSchema, envuelto);
      texto = JSON.stringify(normalizado);
    } else {
      texto = (data.content ?? [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
    }

    const entrada = Number(data.usage?.input_tokens) || 0;
    const salida = Number(data.usage?.output_tokens) || 0;
    const finishReason =
      data.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : data.stop_reason === 'end_turn' ? 'STOP' : 'OTHER';

    return {
      texto,
      finishReason,
      uso: { entrada, salida, total: entrada + salida },
      rateLimit: extraerRateLimit(res.headers),
    };
  }
}
