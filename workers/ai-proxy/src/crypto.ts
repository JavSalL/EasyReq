/**
 * Criptografía simétrica autenticada (AES-256-GCM) para resguardar las API keys
 * de los usuarios en Cloudflare D1.
 *
 * Cada clave se cifra con un IV único de 96 bits y usa el `uid` de Firebase como
 * Additional Authenticated Data (AAD) para vincular criptográficamente la fila a su dueño.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const MIN_SECRET_LENGTH = 16;

export class CryptoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoConfigError';
  }
}

function bytesABase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ABytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Deriva una clave AES-256-GCM determinista a partir de `API_KEYS_SECRET` usando SHA-256.
 */
export async function derivarClave(secret: string): Promise<CryptoKey> {
  const limpio = (secret ?? '').trim();
  if (limpio.length < MIN_SECRET_LENGTH) {
    throw new CryptoConfigError(
      'Falta configurar el secreto de cifrado (API_KEYS_SECRET) en el servidor de IA.'
    );
  }
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(limpio));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/**
 * Cifra una API key vinculándola al `uid` mediante AAD.
 */
export async function cifrarApiKey(
  plainKey: string,
  uid: string,
  secret: string
): Promise<{ ciphertextB64: string; ivB64: string }> {
  const key = await derivarClave(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(uid),
    },
    key,
    encoder.encode(plainKey)
  );
  return {
    ciphertextB64: bytesABase64(new Uint8Array(encrypted)),
    ivB64: bytesABase64(iv),
  };
}

/**
 * Descifra una API key validando su etiqueta GCM contra el `uid` propietario.
 */
export async function descifrarApiKey(
  ciphertextB64: string,
  ivB64: string,
  uid: string,
  secret: string
): Promise<string> {
  const key = await derivarClave(secret);
  const iv = base64ABytes(ivB64);
  const cipher = base64ABytes(ciphertextB64);
  const decrypted = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(uid),
    },
    key,
    cipher
  );
  return decoder.decode(decrypted);
}

/**
 * Genera una máscara segura para mostrar en la UI sin exponer la clave real.
 */
export function enmascararApiKey(plainKey: string): string {
  const limpio = plainKey.trim();
  if (limpio.length >= 10) {
    return `${limpio.slice(0, 4)}••••${limpio.slice(-4)}`;
  }
  if (limpio.length >= 4) {
    return `••••${limpio.slice(-2)}`;
  }
  return '••••';
}
