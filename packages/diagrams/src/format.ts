export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

export function plural(count: number, word: string, pluralWord = `${word}s`): string {
  return `${formatNumber(count)} ${count === 1 ? word : pluralWord}`;
}
