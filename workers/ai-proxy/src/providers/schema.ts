/**
 * Traductor puro de los esquemas OpenAPI definidos en `prompts.ts` (estilo Gemini:
 * STRING, OBJECT, ARRAY, BOOLEAN, INTEGER) hacia JSON Schema estándar y JSON Schema
 * estricto de OpenAI (`additionalProperties: false`, todas las propiedades en `required`,
 * opcionales anulables con `null`).
 */

type JsonObject = Record<string, unknown>;

const MAPA_TIPOS: Record<string, string> = {
  STRING: 'string',
  OBJECT: 'object',
  ARRAY: 'array',
  BOOLEAN: 'boolean',
  INTEGER: 'integer',
  NUMBER: 'number',
};

function normalizarTipo(tipo: unknown): string | undefined {
  if (typeof tipo !== 'string') return undefined;
  return MAPA_TIPOS[tipo.toUpperCase()] ?? tipo.toLowerCase();
}

/**
 * Convierte recursivamente un esquema estilo Gemini a JSON Schema estándar (usado por Anthropic).
 */
export function aJsonSchemaEstandar(schema: JsonObject): JsonObject {
  const tipo = normalizarTipo(schema.type);
  const out: JsonObject = {};
  if (tipo) out.type = tipo;
  if (Array.isArray(schema.enum)) out.enum = [...schema.enum];
  if (typeof schema.description === 'string') out.description = schema.description;

  if (tipo === 'object' && schema.properties && typeof schema.properties === 'object') {
    const propsOrig = schema.properties as Record<string, JsonObject>;
    const propsConv: Record<string, JsonObject> = {};
    for (const [k, v] of Object.entries(propsOrig)) {
      propsConv[k] = aJsonSchemaEstandar(v);
    }
    out.properties = propsConv;
    if (Array.isArray(schema.required)) {
      out.required = [...schema.required];
    }
    out.additionalProperties = false;
  } else if (tipo === 'array' && schema.items && typeof schema.items === 'object') {
    out.items = aJsonSchemaEstandar(schema.items as JsonObject);
  }

  return out;
}

/**
 * Envuelve un esquema cuya raíz es `ARRAY` en `{ items: ... }` porque OpenAI `json_schema`
 * y las herramientas de Anthropic requieren un `object` como raíz.
 */
export function envolverRaizEnObjetoSiEsArray(schema: JsonObject): {
  envuelto: boolean;
  schema: JsonObject;
} {
  if (normalizarTipo(schema.type) !== 'array') {
    return { envuelto: false, schema };
  }
  return {
    envuelto: true,
    schema: {
      type: 'OBJECT',
      properties: {
        items: schema,
      },
      required: ['items'],
    },
  };
}

function hacerAnulable(schema: JsonObject): JsonObject {
  if (Array.isArray(schema.type)) {
    return schema.type.includes('null') ? schema : { ...schema, type: [...schema.type, 'null'] };
  }
  if (typeof schema.type === 'string' && !schema.properties && !schema.items && !schema.enum) {
    return { ...schema, type: [schema.type, 'null'] };
  }
  return { anyOf: [schema, { type: 'null' }] };
}

function convertirAStrictOpenAI(schema: JsonObject): JsonObject {
  const tipo = normalizarTipo(schema.type);
  const out: JsonObject = {};
  if (tipo) out.type = tipo;
  if (Array.isArray(schema.enum)) out.enum = [...schema.enum];
  if (typeof schema.description === 'string') out.description = schema.description;

  if (tipo === 'object' && schema.properties && typeof schema.properties === 'object') {
    const propsOrig = schema.properties as Record<string, JsonObject>;
    const reqSet = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    const propsConv: Record<string, JsonObject> = {};
    const todasClaves = Object.keys(propsOrig);

    for (const k of todasClaves) {
      const conv = convertirAStrictOpenAI(propsOrig[k]);
      propsConv[k] = reqSet.has(k) ? conv : hacerAnulable(conv);
    }

    out.properties = propsConv;
    out.required = todasClaves;
    out.additionalProperties = false;
  } else if (tipo === 'array' && schema.items && typeof schema.items === 'object') {
    out.items = convertirAStrictOpenAI(schema.items as JsonObject);
  }

  return out;
}

/**
 * Produce un JSON Schema compatible con `strict: true` de OpenAI `response_format`.
 */
export function aOpenAIStrictSchema(schemaGemini: JsonObject): {
  envueltoEnItems: boolean;
  schema: JsonObject;
} {
  const { envuelto, schema: raizNormalizada } = envolverRaizEnObjetoSiEsArray(schemaGemini);
  return {
    envueltoEnItems: envuelto,
    schema: convertirAStrictOpenAI(raizNormalizada),
  };
}

/**
 * Elimina recursivamente propiedades opcionales que llegaron en `null` desde OpenAI strict mode,
 * y desenvuelve `.items` si la raíz original era un `ARRAY`.
 */
export function normalizarSalidaDesdeSchema(
  valor: unknown,
  schemaGeminiOriginal: JsonObject,
  envueltoEnItems: boolean
): unknown {
  const raiz =
    envueltoEnItems && valor && typeof valor === 'object' && !Array.isArray(valor)
      ? (valor as Record<string, unknown>).items
      : valor;
  return limpiarNulosSegunEsquema(raiz, schemaGeminiOriginal);
}

function limpiarNulosSegunEsquema(valor: unknown, schema: JsonObject): unknown {
  if (valor === null || valor === undefined) return valor;
  const tipo = normalizarTipo(schema.type);

  if (tipo === 'array' && Array.isArray(valor) && schema.items && typeof schema.items === 'object') {
    return valor.map((item) => limpiarNulosSegunEsquema(item, schema.items as JsonObject));
  }

  if (tipo === 'object' && typeof valor === 'object' && !Array.isArray(valor)) {
    const obj = valor as Record<string, unknown>;
    const props = (schema.properties as Record<string, JsonObject> | undefined) ?? {};
    const reqSet = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    const limpio: Record<string, unknown> = {};

    for (const [k, v] of Object.entries(obj)) {
      if (v === null && !reqSet.has(k)) continue;
      limpio[k] = props[k] ? limpiarNulosSegunEsquema(v, props[k]) : v;
    }
    return limpio;
  }

  return valor;
}
