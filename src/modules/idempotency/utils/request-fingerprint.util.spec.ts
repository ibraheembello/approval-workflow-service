/// <reference types="jest" />
import { fingerprintRequest } from './request-fingerprint.util';

/** Most cases vary only the body, so params stay empty. */
const fingerprintBody = (body: unknown): string => fingerprintRequest({}, body);

describe('fingerprintRequest', () => {
  // The bug this exists to prevent: two decisions on different requests are
  // the same method, the same route and the same body, differing only by the
  // id in the path. Without the params, one request's key would replay its
  // answer for another and the second request would sit untouched.
  it('separates the same body sent for different path parameters', () => {
    const body = { outcome: 'APPROVE' };

    expect(fingerprintRequest({ id: 'request-a' }, body)).not.toBe(
      fingerprintRequest({ id: 'request-b' }, body),
    );
  });

  it('matches when both the parameters and the body match', () => {
    expect(
      fingerprintRequest({ id: 'request-a' }, { outcome: 'APPROVE' }),
    ).toBe(fingerprintRequest({ id: 'request-a' }, { outcome: 'APPROVE' }));
  });

  it('separates the same parameters sent with different bodies', () => {
    expect(fingerprintRequest({ id: 'a' }, { outcome: 'APPROVE' })).not.toBe(
      fingerprintRequest({ id: 'a' }, { outcome: 'REJECT', note: 'no' }),
    );
  });

  it('does not confuse a parameter with a body field of the same name', () => {
    expect(fingerprintRequest({ id: 'x' }, {})).not.toBe(
      fingerprintRequest({}, { id: 'x' }),
    );
  });

  it('produces a sha256 hex digest', () => {
    expect(fingerprintBody({ a: 1 })).toMatch(/^[a-f0-9]{64}$/);
  });

  it('gives the same fingerprint for the same body', () => {
    const body = { outcome: 'APPROVE', note: 'Looks fine.' };
    expect(fingerprintBody(body)).toBe(fingerprintBody({ ...body }));
  });

  // A client that serialises its JSON in a different order on a retry is
  // sending the same request, and must not be told the key was reused.
  it('ignores the order object keys were written in', () => {
    expect(fingerprintBody({ a: 1, b: 2 })).toBe(
      fingerprintBody({ b: 2, a: 1 }),
    );
  });

  it('ignores key order at any depth', () => {
    expect(fingerprintBody({ outer: { a: 1, b: { c: 3, d: 4 } } })).toBe(
      fingerprintBody({ outer: { b: { d: 4, c: 3 }, a: 1 } }),
    );
  });

  // In a list the order is part of the value, so it must change the answer.
  it('respects array order', () => {
    expect(fingerprintBody({ items: [1, 2] })).not.toBe(
      fingerprintBody({ items: [2, 1] }),
    );
  });

  it('treats an absent field and an undefined one as the same request', () => {
    expect(fingerprintBody({ outcome: 'APPROVE' })).toBe(
      fingerprintBody({ outcome: 'APPROVE', note: undefined }),
    );
  });

  it.each([
    ['a changed value', { note: 'one' }, { note: 'two' }],
    ['an added field', { a: 1 }, { a: 1, b: 2 }],
    ['a null against a missing field', { a: 1, b: null }, { a: 1 }],
    ['a number against its string', { a: 1 }, { a: '1' }],
    ['a boolean against its string', { a: true }, { a: 'true' }],
    ['different nesting', { a: { b: 1 } }, { 'a.b': 1 }],
  ])('produces a different fingerprint for %s', (_label, left, right) => {
    expect(fingerprintBody(left)).not.toBe(fingerprintBody(right));
  });

  it('handles an empty body, null and undefined without throwing', () => {
    expect(fingerprintBody({})).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintBody(null)).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintBody(undefined)).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintBody(null)).toBe(fingerprintBody(undefined));
  });

  it('handles nested arrays and objects together', () => {
    const body = { items: [{ b: 2, a: 1 }], meta: { z: 1, y: 2 } };
    const same = { meta: { y: 2, z: 1 }, items: [{ a: 1, b: 2 }] };

    expect(fingerprintBody(body)).toBe(fingerprintBody(same));
  });

  // Two bodies that differ only in a string that happens to contain the
  // separator characters used internally must still differ.
  it('is not confused by separators inside string values', () => {
    expect(fingerprintBody({ a: 'x', b: 'y' })).not.toBe(
      fingerprintBody({ a: 'x","b":"y' }),
    );
  });
});
