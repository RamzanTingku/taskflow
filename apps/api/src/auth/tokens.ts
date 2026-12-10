import { createHash, randomBytes } from "node:crypto";

/** Opaque refresh token: "<family>.<random>". Only its SHA-256 hash is stored. */
export function newRefreshToken(family = randomBytes(12).toString("hex")) {
  const token = `${family}.${randomBytes(32).toString("base64url")}`;
  return { token, family, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function familyOf(token: string): string | null {
  const [family, secret] = token.split(".");
  return family && secret ? family : null;
}
