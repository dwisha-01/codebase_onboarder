/**
 * Design tokens: the one place for colors (light and dark), type scale, spacing, radius, shadows
 * and motion. Components use them through Tailwind classes (`bg-card`, `text-muted-foreground`,
 * `bg-success-soft`, `shadow-md`, `duration-base`...), which read the CSS variables generated
 * here; diagrams and their SVG/PNG export read `palette.diagram` directly. Colors are hex so their
 * contrast can be checked in tests (tokens.test.ts).
 */

export type ThemeName = 'light' | 'dark';

export interface ColorTokens {
  background: string;
  foreground: string;
  card: string;
  'card-foreground': string;
  popover: string;
  'popover-foreground': string;
  primary: string;
  'primary-foreground': string;
  secondary: string;
  'secondary-foreground': string;
  muted: string;
  'muted-foreground': string;
  accent: string;
  'accent-foreground': string;
  border: string;
  input: string;
  ring: string;
  link: string;
  /** Code blocks and inline code. */
  'code-bg': string;
  /** Highlighted lines in the file viewer. */
  highlight: string;
  destructive: string;
  'destructive-foreground': string;
  /** Status colors: solid (icons, dots, strong text), soft (badge/note backgrounds), strong (text on soft). */
  success: string;
  'success-soft': string;
  'success-strong': string;
  warning: string;
  'warning-soft': string;
  'warning-strong': string;
  danger: string;
  'danger-soft': string;
  'danger-strong': string;
  info: string;
  'info-soft': string;
  'info-strong': string;
  /** Callout notes ("static analysis only", "generated suggestion"). */
  note: string;
  'note-border': string;
  'note-foreground': string;
}

export type NodeToneName =
  'default' | 'entry' | 'cycle' | 'focus' | 'related' | 'dim' | 'group' | 'target';
export type EdgeToneName = 'default' | 'highlight' | 'dim' | 'back' | 'cross' | 'typeOnly';

export interface DiagramTokens {
  background: string;
  grid: string;
  text: string;
  muted: string;
  nodeFill: string;
  nodeStroke: string;
  groupFill: string;
  edge: string;
  tones: Record<NodeToneName, { fill: string; stroke: string }>;
  edgeTones: Record<EdgeToneName, string>;
}

export interface SyntaxTokens {
  comment: string;
  keyword: string;
  string: string;
  number: string;
  title: string;
  type: string;
  attr: string;
  meta: string;
}

export interface Palette {
  colors: ColorTokens;
  /** Categorical colors for languages and roles; always shown next to a text label. */
  chart: readonly string[];
  diagram: DiagramTokens;
  syntax: SyntaxTokens;
  shadow: { sm: string; md: string; lg: string };
}

export const palette: Record<ThemeName, Palette> = {
  light: {
    colors: {
      background: '#ffffff',
      foreground: '#0f172a',
      card: '#ffffff',
      'card-foreground': '#0f172a',
      popover: '#ffffff',
      'popover-foreground': '#0f172a',
      primary: '#4338ca',
      'primary-foreground': '#ffffff',
      secondary: '#f1f5f9',
      'secondary-foreground': '#0f172a',
      muted: '#f1f5f9',
      'muted-foreground': '#475569',
      accent: '#eef2ff',
      'accent-foreground': '#312e81',
      border: '#e2e8f0',
      input: '#858fa1',
      ring: '#4f46e5',
      link: '#4338ca',
      'code-bg': '#f8fafc',
      highlight: '#fef9c3',
      destructive: '#b91c1c',
      'destructive-foreground': '#ffffff',
      success: '#15803d',
      'success-soft': '#dcfce7',
      'success-strong': '#14532d',
      warning: '#b45309',
      'warning-soft': '#fef3c7',
      'warning-strong': '#78350f',
      danger: '#b91c1c',
      'danger-soft': '#fee2e2',
      'danger-strong': '#7f1d1d',
      info: '#0369a1',
      'info-soft': '#e0f2fe',
      'info-strong': '#0c4a6e',
      note: '#fffbeb',
      'note-border': '#f59e0b',
      'note-foreground': '#78350f',
    },
    chart: ['#4f46e5', '#0e7490', '#15803d', '#a16207', '#b91c1c', '#7e22ce', '#be185d', '#475569'],
    diagram: {
      background: '#ffffff',
      grid: '#e2e8f0',
      text: '#0f172a',
      muted: '#475569',
      nodeFill: '#ffffff',
      nodeStroke: '#858fa1',
      groupFill: '#f8fafc',
      edge: '#858fa1',
      tones: {
        default: { fill: '#ffffff', stroke: '#858fa1' },
        entry: { fill: '#ecfdf5', stroke: '#059669' },
        cycle: { fill: '#fef2f2', stroke: '#dc2626' },
        focus: { fill: '#e0e7ff', stroke: '#4f46e5' },
        related: { fill: '#eef2ff', stroke: '#818cf8' },
        dim: { fill: '#f8fafc', stroke: '#e2e8f0' },
        group: { fill: '#f8fafc', stroke: '#94a3b8' },
        target: { fill: '#fffbeb', stroke: '#d97706' },
      },
      edgeTones: {
        default: '#858fa1',
        highlight: '#4f46e5',
        dim: '#e2e8f0',
        back: '#dc2626',
        cross: '#8b5cf6',
        typeOnly: '#cbd5e1',
      },
    },
    syntax: {
      comment: '#64748b',
      keyword: '#6d28d9',
      string: '#15803d',
      number: '#c2410c',
      title: '#1d4ed8',
      type: '#0e7490',
      attr: '#9f1239',
      meta: '#b91c1c',
    },
    shadow: {
      sm: '0 1px 2px 0 rgb(15 23 42 / 0.06)',
      md: '0 4px 12px -2px rgb(15 23 42 / 0.08), 0 2px 4px -2px rgb(15 23 42 / 0.06)',
      lg: '0 16px 40px -12px rgb(15 23 42 / 0.22)',
    },
  },
  dark: {
    colors: {
      background: '#0b0f17',
      foreground: '#e2e8f0',
      card: '#111827',
      'card-foreground': '#e2e8f0',
      popover: '#111827',
      'popover-foreground': '#e2e8f0',
      primary: '#a5b4fc',
      'primary-foreground': '#1e1b4b',
      secondary: '#1e293b',
      'secondary-foreground': '#e2e8f0',
      muted: '#1e293b',
      'muted-foreground': '#94a3b8',
      accent: '#1e1b4b',
      'accent-foreground': '#c7d2fe',
      border: '#243042',
      input: '#64748b',
      ring: '#818cf8',
      link: '#a5b4fc',
      'code-bg': '#0f172a',
      highlight: '#3f3a12',
      destructive: '#f87171',
      'destructive-foreground': '#1f0a0a',
      success: '#4ade80',
      'success-soft': '#052e16',
      'success-strong': '#bbf7d0',
      warning: '#fbbf24',
      'warning-soft': '#3b2a06',
      'warning-strong': '#fde68a',
      danger: '#f87171',
      'danger-soft': '#3b0d0d',
      'danger-strong': '#fecaca',
      info: '#38bdf8',
      'info-soft': '#082f49',
      'info-strong': '#bae6fd',
      note: '#261c05',
      'note-border': '#a16207',
      'note-foreground': '#fde68a',
    },
    chart: ['#818cf8', '#22d3ee', '#4ade80', '#facc15', '#f87171', '#c084fc', '#f472b6', '#94a3b8'],
    diagram: {
      background: '#0b0f17',
      grid: '#1e293b',
      text: '#e2e8f0',
      muted: '#94a3b8',
      nodeFill: '#111827',
      nodeStroke: '#64748b',
      groupFill: '#0f172a',
      edge: '#64748b',
      tones: {
        default: { fill: '#111827', stroke: '#64748b' },
        entry: { fill: '#052e1c', stroke: '#34d399' },
        cycle: { fill: '#3b0d0d', stroke: '#f87171' },
        focus: { fill: '#1e1b4b', stroke: '#818cf8' },
        related: { fill: '#172554', stroke: '#6366f1' },
        dim: { fill: '#0b0f17', stroke: '#1f2937' },
        group: { fill: '#0f172a', stroke: '#475569' },
        target: { fill: '#3a2504', stroke: '#fbbf24' },
      },
      edgeTones: {
        default: '#64748b',
        highlight: '#818cf8',
        dim: '#1f2937',
        back: '#f87171',
        cross: '#a78bfa',
        typeOnly: '#334155',
      },
    },
    syntax: {
      comment: '#94a3b8',
      keyword: '#c4b5fd',
      string: '#86efac',
      number: '#fdba74',
      title: '#93c5fd',
      type: '#67e8f9',
      attr: '#fda4af',
      meta: '#fca5a5',
    },
    shadow: {
      sm: '0 1px 2px 0 rgb(0 0 0 / 0.4)',
      md: '0 4px 12px -2px rgb(0 0 0 / 0.5), 0 2px 4px -2px rgb(0 0 0 / 0.4)',
      lg: '0 16px 40px -12px rgb(0 0 0 / 0.7)',
    },
  },
};

/** Theme-independent tokens. Spacing follows Tailwind's 4px step (`--spacing`). */
export const scale = {
  font: {
    sans: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    mono: "ui-monospace, 'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, monospace",
  },
  /** [size, line height] */
  type: {
    xs: ['0.75rem', '1rem'],
    sm: ['0.875rem', '1.25rem'],
    base: ['1rem', '1.5rem'],
    lg: ['1.125rem', '1.75rem'],
    xl: ['1.25rem', '1.75rem'],
    '2xl': ['1.5rem', '2rem'],
    '3xl': ['1.875rem', '2.25rem'],
    display: ['clamp(2rem, 4vw + 1rem, 3.25rem)', '1.1'],
  },
  spacing: '0.25rem',
  radius: { sm: '0.375rem', md: '0.5rem', lg: '0.625rem', xl: '0.875rem' },
  motion: {
    fast: '120ms',
    base: '180ms',
    slow: '280ms',
    ease: 'cubic-bezier(0.2, 0, 0, 1)',
  },
} as const;

const syntaxVars = (s: SyntaxTokens) => Object.entries(s).map(([k, v]) => `--syntax-${k}: ${v};`);

function themeVars(p: Palette): string[] {
  return [
    ...Object.entries(p.colors).map(([k, v]) => `--${k}: ${v};`),
    ...p.chart.map((c, i) => `--chart-${i + 1}: ${c};`),
    ...syntaxVars(p.syntax),
    `--shadow-sm: ${p.shadow.sm};`,
    `--shadow-md: ${p.shadow.md};`,
    `--shadow-lg: ${p.shadow.lg};`,
    `--diagram-background: ${p.diagram.background};`,
    `--diagram-grid: ${p.diagram.grid};`,
  ];
}

/** CSS custom properties for both themes (`:root`/`.light` and `.dark`). */
export function tokensCss(): string {
  const fixed = [
    `--font-sans: ${scale.font.sans};`,
    `--font-mono: ${scale.font.mono};`,
    `--spacing: ${scale.spacing};`,
    ...Object.entries(scale.radius).map(([k, v]) => `--radius-${k}: ${v};`),
    ...Object.entries(scale.type).flatMap(([k, [size, lh]]) => [
      `--text-${k}: ${size};`,
      `--text-${k}--line-height: ${lh};`,
    ]),
    `--duration-fast: ${scale.motion.fast};`,
    `--duration-base: ${scale.motion.base};`,
    `--duration-slow: ${scale.motion.slow};`,
    `--ease-standard: ${scale.motion.ease};`,
  ];
  return [
    `:root, .light { color-scheme: light; ${[...fixed, ...themeVars(palette.light)].join(' ')} }`,
    `.dark { color-scheme: dark; ${themeVars(palette.dark).join(' ')} }`,
  ].join('\n');
}

/** Adds the token variables to the document once (before the first render). */
export function injectTokens(doc: Document = document): void {
  if (doc.getElementById('design-tokens')) return;
  const style = doc.createElement('style');
  style.id = 'design-tokens';
  style.textContent = tokensCss();
  doc.head.prepend(style);
}
