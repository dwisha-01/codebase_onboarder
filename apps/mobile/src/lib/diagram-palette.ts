import type { EdgeTone, NodeTone } from '@onboarder/diagrams';

/** The web app's diagram colors (apps/web/src/design/tokens.ts), light and dark. */
export interface DiagramPalette {
  background: string;
  text: string;
  muted: string;
  groupFill: string;
  tones: Record<NodeTone, { fill: string; stroke: string }>;
  edgeTones: Record<EdgeTone, string>;
}

export const DIAGRAM_PALETTES: Record<'light' | 'dark', DiagramPalette> = {
  light: {
    background: '#fdfcfa',
    text: '#2a211c',
    muted: '#6b5c53',
    groupFill: '#fbf4ee',
    tones: {
      default: { fill: '#ffffff', stroke: '#9a877b' },
      entry: { fill: '#e7f5ec', stroke: '#2b7448' },
      cycle: { fill: '#fde8e4', stroke: '#c0392b' },
      focus: { fill: '#ffead9', stroke: '#c2410c' },
      related: { fill: '#fff5ec', stroke: '#d97a3a' },
      dim: { fill: '#fbf6f2', stroke: '#eee1d7' },
      group: { fill: '#fbf4ee', stroke: '#a89386' },
      target: { fill: '#fff5d6', stroke: '#a86f05' },
    },
    edgeTones: {
      default: '#9a877b',
      highlight: '#c2410c',
      dim: '#eee1d7',
      back: '#c0392b',
      cross: '#7a55a8',
      typeOnly: '#d6c7bc',
    },
  },
  dark: {
    background: '#1c1714',
    text: '#f3eae4',
    muted: '#bba99f',
    groupFill: '#211b18',
    tones: {
      default: { fill: '#241e1a', stroke: '#806e63' },
      entry: { fill: '#16301f', stroke: '#72cf98' },
      cycle: { fill: '#3d1714', stroke: '#ff8a80' },
      focus: { fill: '#3d2614', stroke: '#fb923c' },
      related: { fill: '#33231a', stroke: '#c9783f' },
      dim: { fill: '#1c1714', stroke: '#2e2622' },
      group: { fill: '#211b18', stroke: '#65564d' },
      target: { fill: '#36280b', stroke: '#f2b84b' },
    },
    edgeTones: {
      default: '#806e63',
      highlight: '#fb923c',
      dim: '#2e2622',
      back: '#ff8a80',
      cross: '#b79be0',
      typeOnly: '#463a33',
    },
  },
};

/** Fits a label into a node of this width (the same estimate the layout uses). */
export function fitLabel(text: string, width: number, charWidth = 7): string {
  const max = Math.max(3, Math.floor((width - 16) / charWidth));
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2;

/** Zoom that fits the diagram's width on screen (never above 1, never below MIN_ZOOM). */
export function fitZoom(diagramWidth: number, available: number): number {
  if (diagramWidth <= 0) return 1;
  return Math.max(MIN_ZOOM, Math.min(1, available / diagramWidth));
}
