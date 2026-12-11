export const GENESIS_PREV_HASH = '0'.repeat(64);

// hash = sha256hex(prevHash + canonicalJson(entryWithout{hash,sig}));
// sig = ed25519(hash), encoded as base64. Crypto is implemented outside contracts.
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>();
  function encode(item: unknown, inArray = false): string | undefined {
    if (item === undefined) return inArray ? 'null' : undefined;
    if (item === null) return 'null';
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) throw new TypeError('Non-finite JSON number');
      return JSON.stringify(item);
    }
    if (typeof item === 'string' || typeof item === 'boolean')
      return JSON.stringify(item);
    if (typeof item !== 'object') throw new TypeError('Unsupported JSON value');
    if (ancestors.has(item)) throw new TypeError('Cyclic JSON value');
    ancestors.add(item);
    try {
      if (Array.isArray(item))
        return '[' + Array.from(item, (v) => encode(v, true)).join(',') + ']';
      if (
        Object.getPrototypeOf(item) !== Object.prototype &&
        Object.getPrototypeOf(item) !== null
      ) {
        throw new TypeError('Expected a plain JSON object');
      }
      const record = item as Record<string, unknown>;
      return (
        '{' +
        Object.keys(record)
          .sort()
          .flatMap((key) => {
            const encoded = encode(record[key]);
            return encoded === undefined
              ? []
              : [JSON.stringify(key) + ':' + encoded];
          })
          .join(',') +
        '}'
      );
    } finally {
      ancestors.delete(item);
    }
  }
  const result = encode(value);
  if (result === undefined)
    throw new TypeError('Undefined is not a JSON document');
  return result;
}
