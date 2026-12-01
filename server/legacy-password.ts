import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const cost = { N: 16384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 };

function legacyKey(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 64, cost, (error, key) => error ? reject(error) : resolve(key));
  });
}

// Historical Better Auth used a hexadecimal text salt and NFKC normalization.
export async function verifyLegacyPassword(hash: string, password: string) {
  if (!/^[0-9a-f]{32}:[0-9a-f]{128}$/.test(hash)) return false;
  const [salt, key] = hash.split(":");
  return timingSafeEqual(await legacyKey(password, salt), Buffer.from(key, "hex"));
}

// Only the fictional seed uses this to exercise the existing-account upgrade.
export async function hashFixturePassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await legacyKey(password, salt)).toString("hex");
}
