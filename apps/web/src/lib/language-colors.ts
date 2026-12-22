/** Common languages keep the same chart color everywhere (overview bar, diagram accents). */
const KNOWN: Record<string, number> = {
  TypeScript: 1,
  JavaScript: 2,
  Python: 3,
  Go: 4,
  Rust: 5,
  Java: 6,
  Ruby: 7,
  'C#': 8,
  PHP: 7,
  Kotlin: 6,
  Swift: 5,
  C: 4,
  'C++': 8,
  Shell: 3,
};

/** CSS color for a language: a fixed chart token for common ones, a stable hash for the rest. */
export function languageColor(language: string | null | undefined): string {
  if (!language) return 'var(--muted-foreground)';
  let index = KNOWN[language];
  if (!index) {
    let hash = 0;
    for (const ch of language) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    index = (hash % 8) + 1;
  }
  return `var(--chart-${index})`;
}
