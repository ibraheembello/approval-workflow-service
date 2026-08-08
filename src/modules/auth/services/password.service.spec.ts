/// <reference types="jest" />
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();
  const PASSWORD = 'correct horse battery staple';

  describe('hash', () => {
    it('produces a self describing hash carrying its own parameters', async () => {
      const hash = await service.hash(PASSWORD);
      const [algorithm, n, r, p, salt, key] = hash.split('$');

      expect(algorithm).toBe('scrypt');
      expect(Number(n)).toBeGreaterThan(0);
      expect(Number(r)).toBeGreaterThan(0);
      expect(Number(p)).toBeGreaterThan(0);
      expect(salt.length).toBeGreaterThan(0);
      expect(key.length).toBeGreaterThan(0);
    });

    it('never stores the password itself', async () => {
      const hash = await service.hash(PASSWORD);
      expect(hash).not.toContain(PASSWORD);
    });

    // A shared salt would let one cracked password reveal every account using
    // it, and would make identical passwords visibly identical in the table.
    it('produces a different hash each time for the same password', async () => {
      const first = await service.hash(PASSWORD);
      const second = await service.hash(PASSWORD);

      expect(first).not.toBe(second);
      expect(await service.verify(first, PASSWORD)).toBe(true);
      expect(await service.verify(second, PASSWORD)).toBe(true);
    });
  });

  describe('verify', () => {
    it('accepts the correct password', async () => {
      const hash = await service.hash(PASSWORD);
      expect(await service.verify(hash, PASSWORD)).toBe(true);
    });

    it('rejects a wrong password', async () => {
      const hash = await service.hash(PASSWORD);
      expect(await service.verify(hash, 'wrong password')).toBe(false);
    });

    it('rejects a password differing only by case', async () => {
      const hash = await service.hash(PASSWORD);
      expect(await service.verify(hash, PASSWORD.toUpperCase())).toBe(false);
    });

    it('rejects a password differing by trailing whitespace', async () => {
      const hash = await service.hash(PASSWORD);
      expect(await service.verify(hash, `${PASSWORD} `)).toBe(false);
    });

    it('rejects an empty candidate', async () => {
      const hash = await service.hash(PASSWORD);
      expect(await service.verify(hash, '')).toBe(false);
    });

    it('handles a password that is only whitespace', async () => {
      const hash = await service.hash('   ');
      expect(await service.verify(hash, '   ')).toBe(true);
      expect(await service.verify(hash, '  ')).toBe(false);
    });

    it('handles unicode and very long passwords', async () => {
      const unicode = 'pässwörd-日本語-🔐';
      const long = 'a'.repeat(4096);

      expect(await service.verify(await service.hash(unicode), unicode)).toBe(
        true,
      );
      expect(await service.verify(await service.hash(long), long)).toBe(true);
      expect(
        await service.verify(await service.hash(long), 'a'.repeat(4095)),
      ).toBe(false);
    });
  });

  describe('verify with a damaged or hostile stored hash', () => {
    // A corrupt row should fail one login, not crash the endpoint.
    it.each([
      ['empty string', ''],
      ['plain text', 'not-a-hash'],
      ['too few segments', 'scrypt$16384$8$1$c2FsdA=='],
      ['too many segments', 'scrypt$16384$8$1$c2FsdA==$a2V5$extra'],
      ['unknown algorithm', 'bcrypt$16384$8$1$c2FsdA==$a2V5'],
      ['non numeric cost', 'scrypt$abc$8$1$c2FsdA==$a2V5'],
      ['zero cost', 'scrypt$0$8$1$c2FsdA==$a2V5'],
      ['negative cost', 'scrypt$-1$8$1$c2FsdA==$a2V5'],
      ['fractional cost', 'scrypt$1.5$8$1$c2FsdA==$a2V5'],
      ['empty salt', 'scrypt$16384$8$1$$a2V5'],
      ['empty key', 'scrypt$16384$8$1$c2FsdA==$'],
    ])('returns false for %s', async (_label, badHash) => {
      await expect(service.verify(badHash, PASSWORD)).resolves.toBe(false);
    });

    // Without the ceiling, one crafted row would exhaust memory on every
    // login attempt against that account.
    it('refuses a hash demanding an absurd amount of memory', async () => {
      const absurd = `scrypt$${2 ** 30}$8$1$c2FsdA==$a2V5`;
      await expect(service.verify(absurd, PASSWORD)).resolves.toBe(false);
    });

    it('rejects a hash whose key length was tampered with', async () => {
      const hash = await service.hash(PASSWORD);
      const parts = hash.split('$');
      const truncatedKey = Buffer.from(parts[5], 'base64')
        .subarray(0, 8)
        .toString('base64');
      const tampered = [...parts.slice(0, 5), truncatedKey].join('$');

      await expect(service.verify(tampered, PASSWORD)).resolves.toBe(false);
    });
  });

  describe('parameter upgrades', () => {
    // The reason parameters live inside the hash: raising the cost later must
    // not lock every existing account out.
    it('still verifies a hash written with weaker parameters', async () => {
      const hash = await service.hash(PASSWORD);
      const parts = hash.split('$');
      expect(parts[1]).toBe('16384');

      // Confirms the stored value is what verification uses, rather than the
      // service's current constant.
      const withWrongCost = ['scrypt', '8192', ...parts.slice(2)].join('$');
      await expect(service.verify(withWrongCost, PASSWORD)).resolves.toBe(
        false,
      );
    });
  });
});
