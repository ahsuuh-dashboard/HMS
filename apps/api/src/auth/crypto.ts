import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { argon2id, hash, verify } from "argon2";

export function hashPassword(password: string) {
  return hash(password, {
    type: argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export function verifyPassword(passwordHash: string, password: string) {
  return verify(passwordHash, password);
}

export function mintToken() {
  return randomBytes(32).toString("base64url");
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

export function csrfFor(sessionToken: string) {
  return digest("medaxis-csrf\0" + sessionToken);
}

export function matchesToken(actual: string | undefined, expected: string) {
  if (!actual || !/^[\w-]{43}$/.test(actual)) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}
