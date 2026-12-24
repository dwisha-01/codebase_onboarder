import type { ImpactResponse, SymbolDependent } from '@onboarder/shared';

export interface DistanceGroup<T> {
  distance: number;
  items: T[];
}

/** Items grouped by distance, nearest first (the "By distance" list). */
export function byDistance<T extends { distance: number }>(
  items: readonly T[],
): DistanceGroup<T>[] {
  const groups = new Map<number, T[]>();
  for (const item of items) groups.set(item.distance, [...(groups.get(item.distance) ?? []), item]);
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([distance, list]) => ({ distance, items: list }));
}

export function distanceTitle(distance: number): string {
  return distance === 1
    ? 'Distance 1: imports it directly'
    : `Distance ${distance}: through ${distance - 1} other file${distance > 2 ? 's' : ''}`;
}

/** "via b.ts → c.ts": the files between an affected file and the target, by name. */
export function viaText(chain: readonly string[]): string | null {
  const middle = chain.slice(1, -1);
  return middle.length ? `via ${middle.map((p) => p.split('/').at(-1)).join(' → ')}` : null;
}

export function impactSummary(impact: ImpactResponse): string {
  const n = impact.affected.length;
  return `${n.toLocaleString('en-US')} file${n === 1 ? '' : 's'} import ${impact.target} directly or indirectly within ${impact.maxDepth} step${impact.maxDepth > 1 ? 's' : ''}${impact.moreBeyondMaxDepth ? '; more are further away (increase the distance)' : ''}.`;
}

export function dependentLabel(d: Pick<SymbolDependent, 'path' | 'symbol'>): string {
  return d.symbol ? `${d.symbol} (${d.path})` : `top level of ${d.path}`;
}
