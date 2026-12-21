import { describe, expect, it } from 'vitest';
import { directoryOptions } from '@/lib/diagram-views';
import { resolveFile } from '@/lib/file-match';

const files = ['src/app.ts', 'src/db.ts', 'lib/db.ts', 'src/routes/users.ts'];

describe('resolveFile', () => {
  it('accepts exact paths, unique names and Windows-style separators', () => {
    expect(resolveFile('src/app.ts', files)).toBe('src/app.ts');
    expect(resolveFile('  ./app.ts ', files)).toBe('src/app.ts');
    expect(resolveFile('routes\\users.ts', files)).toBe('src/routes/users.ts');
    expect(resolveFile('APP.TS', files)).toBe('src/app.ts');
  });
  it('refuses ambiguous or unknown names', () => {
    expect(resolveFile('db.ts', files)).toBeNull();
    expect(resolveFile('lib/db.ts', files)).toBe('lib/db.ts');
    expect(resolveFile('nope.ts', files)).toBeNull();
    expect(resolveFile('', files)).toBeNull();
  });
});

describe('directoryOptions', () => {
  it('lists folders up to three levels deep', () => {
    expect(directoryOptions(['a/b/c/d/e.ts', 'x.ts', 'a/f.ts'])).toEqual(['a', 'a/b', 'a/b/c']);
  });
});
