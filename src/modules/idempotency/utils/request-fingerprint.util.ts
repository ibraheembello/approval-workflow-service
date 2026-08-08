import { createHash } from 'node:crypto';

/**
 * A stable fingerprint identifying one request.
 *
 * Covers the path parameters as well as the body, and that is not optional.
 * Two decisions on two different requests are the same method, the same route
 * pattern and the same body: only the id in the path differs. Fingerprinting
 * the body alone would let one request's key replay its answer for another,
 * so a caller would be told a request was approved while it sat untouched.
 *
 * Object keys are sorted before hashing, so two payloads that mean the same
 * thing match no matter what order the client wrote them in. Without that, a
 * client serialising its JSON differently on a retry would look like it had
 * changed the request.
 *
 * Array order is preserved, because in a list the order is part of the value.
 */
export function fingerprintRequest(params: unknown, body: unknown): string {
  // Absent and null are normalised to the same thing, so a request with no
  // body and one carrying a literal null are treated as identical. They mean
  // the same to every endpoint here.
  return createHash('sha256')
    .update(canonicalise({ params: params ?? null, body: body ?? null }))
    .digest('hex');
}

function canonicalise(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalise).join(',')}]`;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      // An absent field and one explicitly set to undefined are the same
      // request, so neither contributes to the fingerprint.
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(
        ([key, entryValue]) =>
          `${JSON.stringify(key)}:${canonicalise(entryValue)}`,
      );

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}
