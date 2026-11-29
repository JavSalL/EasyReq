import {
  embedTexts,
  MAX_OUTPUT_TOKENS_POR_DEFECTO,
  segundosDeEspera,
  usoDe,
} from '../gemini';
import {
  type AIProviderAdapter,
  type OpcionesLlamadaProveedor,
  ProviderApiError,
  type RespuestaProveedor,
} from './types';

function clasificarErrorGemini(status: number, detail: string, modelo?: string): ProviderApiError {
  const d = detail.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    (status === 400 && (d.includes('api_key_invalid') || d.includes('api key not valid')))
  ) {
    return new ProviderApiError(
      'KEY_INVALID',
      'Tu API key de Google Gemini es inválida, expiró o no tiene permisos para este servicio.'
    );
  }

  if (status === 404 || (status === 400 && d.includes('model') && d.includes('not found'))) {
    const sufijo = modelo ? ` «${modelo}»` : '';
    return new ProviderApiError(
      'MODEL_NOT_FOUND',
      `El modelo${sufijo} no está disponible para tu API key de Google Gemini. Edita tu API en «Mis APIs de IA» y elige otro modelo (por ejemplo, gemini-3.5-flash-lite).`
    );
  }

  if (status === 429) {
    const esCuotaDiariaOBilling =
      d.includes('perday') ||
      d.includes('per_day') ||
      d.includes('permodelperday') ||
      d.includes('billing') ||
      d.includes('quota_limit_value":"0') ||
      d.includes('daily');

    if (esCuotaDiariaOBilling) {
      return new ProviderApiError(
        'KEY_QUOTA_EXCEEDED',
        'Tu API de Google Gemini alcanzó su límite de cuota diaria o de tokens asignados. Cambia a otra API o revisa tu plan en Google AI Studio.'
      );
    }

    const retryAfter = segundosDeEspera(detail) ?? 30;
    return new ProviderApiError(
      'KEY_RATE_LIMITED',
      `Tu API de Google Gemini alcanzó su límite de peticiones por minuto. Espera ${retryAfter}s para continuar.`,
      retryAfter
    );
  }

  if (status >= 400 && status < 500) {
    return new ProviderApiError(
      'INVALID_REQUEST',
      'Google Gemini rechazó la petición porque el contenido o el archivo excede lo permitido.'
    );
  }

  return new ProviderApiError(
    'PROVIDER_UNAVAILABLE',
    'Google Gemini no está disponible en este momento. Inténtalo de nuevo.'
  );
}

export class GeminiAdapter implements AIProviderAdapter {
  readonly id = 'gemini' as const;
  readonly soportaEmbeddings = true;

  async validarKey(apiKey: string, modelo?: string): Promise<void> {
    const url = modelo
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}`
      : 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1';
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw clasificarErrorGemini(res.status, detail, modelo);
    }
    if (modelo) {
      const info = (await res.json().catch(() => null)) as {
        supportedGenerationMethods?: string[];
      } | null;
      if (
        info?.supportedGenerationMethods &&
        !info.supportedGenerationMethods.includes('generateContent')
      ) {
        throw new ProviderApiError(
          'MODEL_NOT_FOUND',
          `El modelo «${modelo}» no soporta generación de texto en Google Gemini. Elige otro modelo (por ejemplo, gemini-3.5-flash-lite).`
        );
      }
    }
  }

  async generar(
    prompt: string,
    apiKey: string,
    modelo: string,
    opciones: OpcionesLlamadaProveedor = {}
  ): Promise<RespuestaProveedor> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`;

    const parts: Array<Record<string, unknown>> = [];
    if (opciones.inlineData) {
      parts.push({
        inline_data: { mime_type: opciones.inlineData.mimeType, data: opciones.inlineData.data },
      });
    }
    parts.push({ text: prompt });

    const responseMimeType = opciones.responseMimeType ?? 'application/json';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType,
          temperature: opciones.temperature ?? 0.2,
          maxOutputTokens: opciones.maxOutputTokens ?? MAX_OUTPUT_TOKENS_POR_DEFECTO,
          ...(opciones.responseSchema && responseMimeType === 'application/json'
            ? { responseSchema: opciones.responseSchema }
            : {}),
        },
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw clasificarErrorGemini(res.status, detail, modelo);
    }

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const candidato = data.candidates?.[0];
    const finishRaw = candidato?.finishReason;
    const finishReason =
      finishRaw === 'MAX_TOKENS' ? 'MAX_TOKENS' : finishRaw === 'STOP' ? 'STOP' : 'OTHER';

    return {
      texto: (candidato?.content?.parts ?? []).map((p) => p.text ?? '').join(''),
      finishReason,
      uso: usoDe(data.usageMetadata),
    };
  }

  async embedir(textos: string[], apiKey: string): Promise<number[][]> {
    try {
      return await embedTexts(textos, apiKey, 'gemini-embedding-001', 768);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const statusMatch = /respondió (\d{3}):\s*([\s\S]*)/.exec(msg);
      if (statusMatch) {
        throw clasificarErrorGemini(Number(statusMatch[1]), statusMatch[2] ?? '');
      }
      throw new ProviderApiError(
        'PROVIDER_UNAVAILABLE',
        'No se pudieron calcular embeddings con Google Gemini.'
      );
    }
  }
}
