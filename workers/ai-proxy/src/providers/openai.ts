import { aOpenAIStrictSchema, normalizarSalidaDesdeSchema } from './schema';
import {
  type AIProviderAdapter,
  type OpcionesLlamadaProveedor,
  ProviderApiError,
  type RateLimitProveedor,
  type RespuestaProveedor,
} from './types';

function enteroHeader(headers: Headers, nombre: string): number | undefined {
  const v = headers.get(nombre);
  if (!v) return undefined;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function parsearRetryAfter(headers: Headers): number {
  const retry = headers.get('retry-after');
  if (retry) {
    const s = Number.parseInt(retry, 10);
    if (Number.isFinite(s) && s > 0) return s;
  }
  const resetTokens = headers.get('x-ratelimit-reset-tokens') ?? '';
  const m = /(\d+(?:\.\d+)?)s/.exec(resetTokens);
  if (m) return Math.ceil(Number(m[1])) + 1;
  return 20;
}

function extraerRateLimit(headers: Headers): RateLimitProveedor | undefined {
  const tokensRestantes = enteroHeader(headers, 'x-ratelimit-remaining-tokens');
  const tokensLimite = enteroHeader(headers, 'x-ratelimit-limit-tokens');
  const peticionesRestantes = enteroHeader(headers, 'x-ratelimit-remaining-requests');
  const peticionesLimite = enteroHeader(headers, 'x-ratelimit-limit-requests');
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

function clasificarErrorOpenAI(
  status: number,
  detail: string,
  headers: Headers,
  modelo?: string
): ProviderApiError {
  let code = '';
  let type = '';
  let message = '';
  try {
    const parsed = JSON.parse(detail) as { error?: { code?: string; type?: string; message?: string } };
    code = (parsed?.error?.code ?? '').toLowerCase();
    type = (parsed?.error?.type ?? '').toLowerCase();
    message = (parsed?.error?.message ?? '').toLowerCase();
  } catch {
    message = detail.toLowerCase();
  }

  if (status === 401 || status === 403 || code === 'invalid_api_key') {
    return new ProviderApiError(
      'KEY_INVALID',
      'Tu API key de OpenAI es inválida, expiró o no tiene permisos.'
    );
  }

  if (status === 404 || code === 'model_not_found') {
    const sufijo = modelo ? ` «${modelo}»` : '';
    return new ProviderApiError(
      'MODEL_NOT_FOUND',
      `El modelo${sufijo} no está disponible para tu cuenta de OpenAI. Edita tu API en «Mis APIs de IA» y elige otro modelo.`
    );
  }

  if (status === 429) {
    if (
      code === 'insufficient_quota' ||
      type === 'insufficient_quota' ||
      message.includes('exceeded your current quota') ||
      message.includes('billing')
    ) {
      return new ProviderApiError(
        'KEY_QUOTA_EXCEEDED',
        'Tu cuenta de OpenAI agotó su saldo o límite de facturación. Revisa tus créditos en OpenAI Platform o usa otra API.'
      );
    }
    const retryAfter = parsearRetryAfter(headers);
    return new ProviderApiError(
      'KEY_RATE_LIMITED',
      `Tu API de OpenAI alcanzó su límite por minuto. Espera ${retryAfter}s para continuar.`,
      retryAfter
    );
  }

  if (status >= 400 && status < 500) {
    return new ProviderApiError(
      'INVALID_REQUEST',
      'OpenAI rechazó la petición porque el contenido o archivo supera los límites del modelo.'
    );
  }

  return new ProviderApiError(
    'PROVIDER_UNAVAILABLE',
    'OpenAI no está disponible en este momento. Inténtalo de nuevo.'
  );
}

export class OpenAIAdapter implements AIProviderAdapter {
  readonly id = 'openai' as const;
  readonly soportaEmbeddings = true;

  async validarKey(apiKey: string, modelo?: string): Promise<void> {
    const url = modelo
      ? `https://api.openai.com/v1/models/${encodeURIComponent(modelo)}`
      : 'https://api.openai.com/v1/models';
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw clasificarErrorOpenAI(res.status, detail, res.headers, modelo);
    }
  }

  async generar(
    prompt: string,
    apiKey: string,
    modelo: string,
    opciones: OpcionesLlamadaProveedor = {}
  ): Promise<RespuestaProveedor> {
    const responseMimeType = opciones.responseMimeType ?? 'application/json';

    const content: unknown = opciones.inlineData
      ? [
          {
            type: 'file',
            file: {
              filename: 'documento.pdf',
              file_data: `data:${opciones.inlineData.mimeType};base64,${opciones.inlineData.data}`,
            },
          },
          { type: 'text', text: prompt },
        ]
      : prompt;

    let responseFormat: Record<string, unknown> | undefined;
    let estricto: { envueltoEnItems: boolean; schema: Record<string, unknown> } | null = null;
    if (responseMimeType === 'application/json') {
      if (opciones.responseSchema) {
        estricto = aOpenAIStrictSchema(opciones.responseSchema);
        responseFormat = {
          type: 'json_schema',
          json_schema: {
            name: 'easyreq_output',
            strict: true,
            schema: estricto.schema,
          },
        };
      } else {
        responseFormat = { type: 'json_object' };
      }
    }

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelo,
        messages: [{ role: 'user', content }],
        temperature: opciones.temperature ?? 0.2,
        max_tokens: opciones.maxOutputTokens ?? 8192,
        ...(responseFormat ? { response_format: responseFormat } : {}),
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw clasificarErrorOpenAI(res.status, detail, res.headers, modelo);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };

    const choice = data.choices?.[0];
    let texto = choice?.message?.content ?? '';

    if (estricto && opciones.responseSchema && texto.trim()) {
      try {
        const parsed = JSON.parse(texto);
        const normalizado = normalizarSalidaDesdeSchema(
          parsed,
          opciones.responseSchema,
          estricto.envueltoEnItems
        );
        texto = JSON.stringify(normalizado);
      } catch {
        // Si llegó truncado por tokens, se devuelve tal cual para que el reintento lo maneje.
      }
    }

    const entrada = Number(data.usage?.prompt_tokens) || 0;
    const salida = Number(data.usage?.completion_tokens) || 0;
    const total = Number(data.usage?.total_tokens) || entrada + salida;
    const finishRaw = choice?.finish_reason;
    const finishReason =
      finishRaw === 'length' ? 'MAX_TOKENS' : finishRaw === 'stop' ? 'STOP' : 'OTHER';

    return {
      texto,
      finishReason,
      uso: { entrada, salida, total },
      rateLimit: extraerRateLimit(res.headers),
    };
  }

  async embedir(textos: string[], apiKey: string): Promise<number[][]> {
    const TANDA = 100;
    const vectores: number[][] = [];
    for (let i = 0; i < textos.length; i += TANDA) {
      const slice = textos.slice(i, i + TANDA);
      const res = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: slice,
          dimensions: 768,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw clasificarErrorOpenAI(res.status, detail, res.headers);
      }
      const data = (await res.json()) as {
        data?: Array<{ index: number; embedding: number[] }>;
      };
      const ordenados = [...(data.data ?? [])].sort((a, b) => a.index - b.index);
      vectores.push(...ordenados.map((item) => item.embedding));
    }
    return vectores;
  }
}
