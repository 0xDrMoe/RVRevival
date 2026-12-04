// Encrypts custom bot tokens for data/bot.db. AES-256-GCM with the key in
// CUSTOM_BOT_KEY (.env only, never in the database): 32 bytes as 64 hex
// characters or base64. A copy of the database alone can't start anyone's bot.
//
// Stored form: "v1:<iv>:<tag>:<ciphertext>", each part base64url.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";

export class VaultError extends Error {
  name = "VaultError";
}

// The key as a 32-byte Buffer, or null when `text` is empty. Throws on a bad key.
export function parseVaultKey(text) {
  const value = typeof text === "string" ? text.trim() : "";
  if (!value) {
    return null;
  }
  const key = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new VaultError("CUSTOM_BOT_KEY must be 32 bytes: 64 hex characters, or base64. Make one with: openssl rand -hex 32");
  }
  return key;
}

// `aad` ties the secret to its row (the server's ID), so a token can't be
// moved to another server's row.
export function sealSecret(key, plain, aad = "") {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(String(aad)));
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(":");
}

export function openSecret(key, sealed, aad = "") {
  const [version, iv, tag, data] = String(sealed ?? "").split(":");
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new VaultError("That secret isn't in a form this bot reads.");
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(String(aad)));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new VaultError("Couldn't decrypt the secret. Was CUSTOM_BOT_KEY changed?");
  }
}
