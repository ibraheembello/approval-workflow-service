import {
  ScryptOptions,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';

/**
 * Wrapped by hand rather than with promisify, which resolves to the overload
 * without an options argument and so silently loses the cost parameters.
 */
function scryptAsync(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Password hashing.
 *
 * Uses scrypt from Node's standard library. It is a memory hard function
 * designed for exactly this, and it needs no third party package and no native
 * build step, which keeps the dependency list honest and the install
 * reproducible on any machine that can run Node.
 *
 * Every hash records the parameters used to produce it:
 *
 *   scrypt$16384$8$1$<salt base64>$<key base64>
 *
 * That means the cost can be raised later without invalidating existing
 * accounts. Old hashes keep verifying against their own parameters, and new
 * ones are written with the new cost.
 */

/**
 * Cost parameters. Memory used is roughly 128 * N * r bytes, so these settle
 * at about 16 MB and a few tens of milliseconds per hash. High enough to make
 * offline cracking expensive, low enough that a login is not a denial of
 * service against the service itself.
 */
const SCRYPT_COST_N = 16384;
const SCRYPT_BLOCK_SIZE_R = 8;
const SCRYPT_PARALLELISM_P = 1;
const KEY_LENGTH_BYTES = 64;
const SALT_LENGTH_BYTES = 16;
const ALGORITHM_LABEL = 'scrypt';

/** Node refuses to allocate past this, so it must cover 128 * N * r. */
const MAX_MEMORY_BYTES = 64 * 1024 * 1024;

@Injectable()
export class PasswordService {
  async hash(plainText: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH_BYTES);
    const derived = await this.derive(plainText, salt, {
      n: SCRYPT_COST_N,
      r: SCRYPT_BLOCK_SIZE_R,
      p: SCRYPT_PARALLELISM_P,
    });

    return [
      ALGORITHM_LABEL,
      SCRYPT_COST_N,
      SCRYPT_BLOCK_SIZE_R,
      SCRYPT_PARALLELISM_P,
      salt.toString('base64'),
      derived.toString('base64'),
    ].join('$');
  }

  /**
   * Compares a candidate password against a stored hash.
   *
   * Returns false rather than throwing on a malformed or unrecognised hash. A
   * corrupt row should fail one login, not crash the endpoint, and the caller
   * has no useful way to react to the difference anyway.
   */
  async verify(storedHash: string, candidate: string): Promise<boolean> {
    const parsed = parseHash(storedHash);

    if (parsed === null) {
      return false;
    }

    const derived = await this.derive(candidate, parsed.salt, parsed.cost);

    if (derived.length !== parsed.key.length) {
      return false;
    }

    // Constant time, so the comparison itself reveals nothing about how much
    // of the hash matched.
    return timingSafeEqual(derived, parsed.key);
  }

  private async derive(
    plainText: string,
    salt: Buffer,
    cost: ScryptCost,
  ): Promise<Buffer> {
    return scryptAsync(plainText, salt, KEY_LENGTH_BYTES, {
      N: cost.n,
      r: cost.r,
      p: cost.p,
      maxmem: MAX_MEMORY_BYTES,
    });
  }
}

interface ScryptCost {
  n: number;
  r: number;
  p: number;
}

interface ParsedHash {
  cost: ScryptCost;
  salt: Buffer;
  key: Buffer;
}

function parseHash(storedHash: string): ParsedHash | null {
  if (typeof storedHash !== 'string') {
    return null;
  }

  const parts = storedHash.split('$');

  if (parts.length !== 6 || parts[0] !== ALGORITHM_LABEL) {
    return null;
  }

  const [, rawN, rawR, rawP, rawSalt, rawKey] = parts;

  const n = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);

  if (!isPositiveInteger(n) || !isPositiveInteger(r) || !isPositiveInteger(p)) {
    return null;
  }

  // A hash claiming an absurd cost would otherwise let a single crafted row
  // exhaust memory on every verification attempt.
  if (128 * n * r > MAX_MEMORY_BYTES) {
    return null;
  }

  const salt = Buffer.from(rawSalt, 'base64');
  const key = Buffer.from(rawKey, 'base64');

  if (salt.length === 0 || key.length === 0) {
    return null;
  }

  return { cost: { n, r, p }, salt, key };
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}
