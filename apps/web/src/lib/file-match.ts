/** Resolves typed text to one known file: an exact path, or a unique path suffix / file name. */
export function resolveFile(text: string, files: readonly string[]): string | null {
  const query = text
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '');
  if (!query) return null;
  if (files.includes(query)) return query;
  const lower = query.toLowerCase();
  const matches = files.filter(
    (f) => f.toLowerCase() === lower || f.toLowerCase().endsWith(`/${lower}`),
  );
  return matches.length === 1 ? matches[0]! : null;
}
