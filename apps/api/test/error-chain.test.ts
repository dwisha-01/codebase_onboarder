import { describe, expect, it } from 'vitest';
import { describeErrorChain, networkHint } from '../src/lib/error-chain.js';

function fetchFailed(cause: Error): TypeError {
  return new TypeError('fetch failed', { cause });
}

describe('describeErrorChain', () => {
  it('surfaces the hidden cause and its code', () => {
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND huggingface.co'), {
      code: 'ENOTFOUND',
    });
    expect(describeErrorChain(fetchFailed(cause))).toEqual([
      'TypeError: fetch failed',
      'Error: getaddrinfo ENOTFOUND huggingface.co [ENOTFOUND]',
    ]);
  });

  it('handles non-Error values and stops at maxDepth', () => {
    expect(describeErrorChain('boom')).toEqual(['boom']);
    const loop = new Error('a');
    (loop as Error & { cause: unknown }).cause = loop;
    expect(describeErrorChain(loop, 3)).toHaveLength(3);
  });
});

describe('networkHint', () => {
  it.each([
    ['Error: getaddrinfo ENOTFOUND huggingface.co [ENOTFOUND]', /DNS/],
    ['Error: read ECONNRESET [ECONNRESET]', /blocking/],
    [
      'Error: unable to get local issuer certificate [UNABLE_TO_GET_ISSUER_CERT_LOCALLY]',
      /--use-system-ca/,
    ],
  ])('%s', (line, hint) => {
    expect(networkHint(['TypeError: fetch failed', line])).toMatch(hint);
  });

  it('returns null for unrelated errors', () => {
    expect(networkHint(['Error: something else'])).toBeNull();
  });
});
