import { z } from "zod";

export const gatewayCredentialsSchema = z.object({
  accessClientId: z.string(),
  accessClientSecret: z.string(),
  apiKey: z.string(),
});
const encoder = new TextEncoder();

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function encode(value: Uint8Array): string {
  return btoa(String.fromCharCode(...value));
}

async function key(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", decode(secret), { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function seal(value: unknown, secret: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
    await key(secret),
    encoder.encode(JSON.stringify(value)),
  );
  return `${encode(iv)}.${encode(new Uint8Array(ciphertext))}`;
}

export async function unseal<T>(
  value: string,
  secret: string,
  context: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const [iv, ciphertext] = value.split(".");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(iv), additionalData: encoder.encode(context) },
    await key(secret),
    decode(ciphertext),
  );
  return schema.parse(JSON.parse(new TextDecoder().decode(plaintext)));
}

export async function fingerprint(input: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
