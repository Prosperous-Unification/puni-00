type FingerprintValue = null | boolean | number | string | readonly FingerprintValue[];

/**
 * Hashes the detached SQLite roll-up evidence by value. Bun's native serializer
 * preserves an integer-valued number's JSC storage representation, which can
 * differ between equivalent reads. Collection order still participates in
 * the key because the presentation consumes the captured order.
 */
export function fingerprintEvidence(value: unknown): string {
  return new Bun.CryptoHasher('sha256').update(JSON.stringify(encode(value))).digest('hex');
}

function encode(value: unknown): FingerprintValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value) && !Object.is(value, -0)) return value;
    return ['number', Object.is(value, -0) ? '-0' : String(value)];
  }
  if (value === undefined) return ['undefined'];
  if (typeof value === 'bigint') return ['bigint', String(value)];
  if (Array.isArray(value)) {
    const entries: readonly unknown[] = value;
    return [
      'array',
      Array.from(entries, (entry, index) =>
        Object.hasOwn(entries, index) ? encode(entry) : ['missing'],
      ),
    ];
  }
  if (value instanceof Map) {
    const entries: ReadonlyMap<unknown, unknown> = value;
    return ['map', Array.from(entries, ([key, entry]) => [encode(key), encode(entry)])];
  }
  if (value instanceof Set) {
    const entries: ReadonlySet<unknown> = value;
    return ['set', Array.from(entries, encode)];
  }
  if (typeof value !== 'object')
    throw new Error('Space roll-up fingerprint received unsupported evidence');
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    throw new Error('Space roll-up fingerprint received a non-record object');
  return [
    'record',
    Object.entries(value).map(([key, entry]: [string, unknown]) => [key, encode(entry)]),
  ];
}
