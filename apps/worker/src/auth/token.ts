// Token de sessão assinado com HMAC-SHA256 (seção 5.3 do LLD).
//
//   token   = base64url(payload) + "." + base64url(HMAC(chave, base64url(payload)))
//   payload = { "v": 1, "sid": "<uuid>", "iat": <epoch s> }

import { z } from "zod";

const TOKEN_VERSION = 1;
const MIN_KEY_BYTES = 32;
const MAX_TOKEN_LENGTH = 512;

const PayloadSchema = z.object({
  v: z.literal(TOKEN_VERSION),
  sid: z.uuid(),
  iat: z.number().int().nonnegative(),
});

export type TokenPayload = z.infer<typeof PayloadSchema>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Cache da chave importada por isolate. A chave muda só com um novo deploy.
let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;

function hmacKey(secret: string): Promise<CryptoKey> {
  if (cachedKey?.secret !== secret) {
    const raw = base64ToBytes(secret);
    if (!raw || raw.length < MIN_KEY_BYTES) {
      throw new Error(`SESSION_HMAC_KEY precisa ter pelo menos ${MIN_KEY_BYTES} bytes em base64`);
    }
    const key = crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
    cachedKey = { secret, key };
  }
  return cachedKey.key;
}

export async function signToken(sid: string, secret: string, now: number = Date.now()): Promise<string> {
  const payload: TokenPayload = { v: TOKEN_VERSION, sid, iat: Math.floor(now / 1000) };
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body));
  return `${body}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/**
 * Retorna o payload se o token for válido, ou null. A comparação da assinatura
 * é feita por `crypto.subtle.verify`, que roda em tempo constante.
 */
export async function verifyToken(token: string, secret: string): Promise<TokenPayload | null> {
  if (token.length > MAX_TOKEN_LENGTH) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];

  const signature = base64UrlToBytes(sig);
  if (!signature) return null;

  const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), signature, encoder.encode(body));
  if (!ok) return null;

  const json = base64UrlToBytes(body);
  if (!json) return null;
  try {
    const parsed = PayloadSchema.safeParse(JSON.parse(decoder.decode(json)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------- base64 ----------

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Decodifica base64url aceitando só a forma canônica. Sem essa checagem, o
 * último caractere tem bits que o decodificador ignora, e um mesmo token
 * teria mais de uma escrita válida (por exemplo, terminar em "A" ou "B").
 */
function base64UrlToBytes(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const bytes = base64ToBytes(text.replace(/-/g, "+").replace(/_/g, "/"));
  if (!bytes || bytesToBase64Url(bytes) !== text) return null;
  return bytes;
}

function base64ToBytes(text: string): Uint8Array | null {
  try {
    const padded = text.padEnd(Math.ceil(text.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
