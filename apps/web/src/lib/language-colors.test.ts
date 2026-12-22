import { describe, expect, it } from 'vitest';
import { languageColor } from './language-colors';

describe('languageColor', () => {
  it('gives common languages fixed chart colors', () => {
    expect(languageColor('TypeScript')).toBe('var(--chart-1)');
    expect(languageColor('Python')).toBe('var(--chart-3)');
  });
  it('is stable for other languages and neutral for unknown ones', () => {
    expect(languageColor('Elixir')).toBe(languageColor('Elixir'));
    expect(languageColor('Elixir')).toMatch(/^var\(--chart-[1-8]\)$/);
    expect(languageColor(null)).toBe('var(--muted-foreground)');
  });
});
