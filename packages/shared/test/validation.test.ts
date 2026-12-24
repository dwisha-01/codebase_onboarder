import { describe, expect, it } from 'vitest';
import { EXAMPLE_REPOSITORIES, validateAnalyzeForm } from '../src/client-rules.js';

describe('validateAnalyzeForm (same rules as the server)', () => {
  it('accepts a plain GitHub URL with or without a ref', () => {
    expect(validateAnalyzeForm({ url: 'https://github.com/pallets/flask', ref: '' })).toEqual({});
    expect(
      validateAnalyzeForm({ url: 'https://github.com/pallets/flask.git', ref: 'v3.0.0' }),
    ).toEqual({});
    expect(validateAnalyzeForm({ url: '  https://github.com/a/b  ', ref: 'release/1.x' })).toEqual(
      {},
    );
  });

  it('requires a URL', () => {
    expect(validateAnalyzeForm({ url: '   ', ref: '' }).url).toMatch(
      /Enter a GitHub repository URL/,
    );
  });

  it.each([
    'http://github.com/a/b',
    'https://gitlab.com/a/b',
    'https://github.com/a',
    'https://github.com/a/b/../../evil',
    'git@github.com:a/b.git',
    'https://user:token@github.com/a/b',
    'not a url',
  ])('rejects %s with a message', (url) => {
    const errors = validateAnalyzeForm({ url, ref: '' });
    expect(errors.url).toBeTruthy();
    expect(errors.ref).toBeUndefined();
  });

  it.each(['has space', '../main', '-rf', 'a..b', 'x;rm', 'main.lock'])(
    'rejects the ref %j',
    (ref) => {
      const errors = validateAnalyzeForm({ url: 'https://github.com/a/b', ref });
      expect(errors.ref).toBeTruthy();
      expect(errors.url).toBeUndefined();
    },
  );

  it('example repositories are all valid', () => {
    for (const example of EXAMPLE_REPOSITORIES)
      expect(validateAnalyzeForm({ url: example.url, ref: '' })).toEqual({});
    expect(EXAMPLE_REPOSITORIES).toHaveLength(3);
  });
});
