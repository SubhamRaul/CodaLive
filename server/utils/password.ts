import {
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(scryptCallback);
const PASSWORD_BYTES = 64;

// Store the salt alongside the hash so login can repeat the same calculation.
export async function hashPassword(password: string) {
  const salt = randomUUID();
  const derived = (await scrypt(password, salt, PASSWORD_BYTES)) as Buffer;
  return salt + ":" + derived.toString("hex");
}

export async function matchesPassword(password: string, stored: string) {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex || !/^[a-f0-9]{128}$/i.test(expectedHex)) {
    return false;
  }
  const actual = (await scrypt(password, salt, PASSWORD_BYTES)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(expectedHex, "hex"));
}
