export const CRYPTO_VERSION = 1;
export const PBKDF2_ITERATIONS = 600_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const VERIFIER_TEXT = "lifegrid-key-verifier-v1";

function bytesToBase64(bytes) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function additionalData(context) {
  return encoder.encode(`lifegrid:v${CRYPTO_VERSION}:${context}`);
}

export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveEncryptionKey(password, salt, iterations = PBKDF2_ITERATIONS) {
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    passwordKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptText(key, plaintext, context) {
  const iv = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: additionalData(context), tagLength: 128 },
    key,
    encoder.encode(plaintext)
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
    encryptionVersion: CRYPTO_VERSION
  };
}

export async function decryptText(key, payload, context) {
  if (payload?.encryptionVersion !== CRYPTO_VERSION) throw new Error("Unsupported encryption version");
  const decrypted = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: base64ToBytes(payload.iv),
      additionalData: additionalData(context),
      tagLength: 128
    },
    key,
    base64ToBytes(payload.ciphertext)
  );
  return decoder.decode(decrypted);
}

export async function encryptJson(key, value, context) {
  return encryptText(key, JSON.stringify(value), context);
}

export async function decryptJson(key, payload, context) {
  return JSON.parse(await decryptText(key, payload, context));
}

export async function createKeyConfig(password) {
  const salt = randomBytes(32);
  const key = await deriveEncryptionKey(password, salt);
  const verifier = await encryptText(key, VERIFIER_TEXT, "verifier");
  return {
    key,
    config: {
      version: CRYPTO_VERSION,
      kdf: "PBKDF2",
      hash: "SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      verifier,
      createdAt: new Date().toISOString()
    }
  };
}

export async function unlockKey(password, config) {
  const validIterations = Number.isSafeInteger(config?.iterations)
    && config.iterations >= 100_000
    && config.iterations <= 10_000_000;
  if (
    config?.version !== CRYPTO_VERSION
    || config?.kdf !== "PBKDF2"
    || config?.hash !== "SHA-256"
    || !validIterations
  ) {
    throw new Error("Unsupported key configuration");
  }
  const key = await deriveEncryptionKey(password, base64ToBytes(config.salt), config.iterations);
  const verifier = await decryptText(key, config.verifier, "verifier");
  if (verifier !== VERIFIER_TEXT) throw new Error("Invalid password");
  return key;
}
