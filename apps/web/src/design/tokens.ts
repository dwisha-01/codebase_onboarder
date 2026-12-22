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

// "Survey map" palette: paper and ink with one teal accent; highlighter yellow only for marks.
export const palette: Record<ThemeName, Palette> = {
  light: {
    colors: {
      background: '#f6f7f4',
      foreground: '#1a1e1c',
      card: '#ffffff',
      'card-foreground': '#1a1e1c',
      popover: '#ffffff',
      'popover-foreground': '#1a1e1c',
      primary: '#0e6e5c',
      'primary-foreground': '#ffffff',
      secondary: '#eceee9',
      'secondary-foreground': '#1a1e1c',
      muted: '#eceee9',
      'muted-foreground': '#565f5a',
      accent: '#e1f0ec',
      'accent-foreground': '#0a4a3e',
      border: '#dcdfd8',
      input: '#838b85',
      ring: '#0e6e5c',
      link: '#0b6352',
      'code-bg': '#f1f3ef',
      highlight: '#fbe9a6',
      destructive: '#b42318',
      'destructive-foreground': '#ffffff',
      success: '#1d7139',
      'success-soft': '#e3f3e6',
      'success-strong': '#14532d',
      warning: '#965506',
      'warning-soft': '#fbefd5',
      'warning-strong': '#6b3a05',
      danger: '#b42318',
      'danger-soft': '#fbe4e1',
      'danger-strong': '#7a1a12',
      info: '#1d5e8c',
      'info-soft': '#e4eef6',
      'info-strong': '#123e5e',
      note: '#fbf3da',
      'note-border': '#c99a1e',
      'note-foreground': '#5c4306',
    },
    chart: ['#0e6e5c', '#2f6db5', '#8f6807', '#8e3b8e', '#b4492d', '#56701c', '#4f5d75', '#b03a62'],
    diagram: {
      background: '#fbfbf9',
      grid: '#e3e6e0',
      text: '#1a1e1c',
      muted: '#565f5a',
      nodeFill: '#ffffff',
      nodeStroke: '#838b85',
      groupFill: '#f3f5f1',
      edge: '#838b85',
      tones: {
        default: { fill: '#ffffff', stroke: '#838b85' },
        entry: { fill: '#e6f4ec', stroke: '#1d7139' },
        cycle: { fill: '#fbe9e6', stroke: '#c0392b' },
        focus: { fill: '#ddefea', stroke: '#0e6e5c' },
        related: { fill: '#eef6f3', stroke: '#3a8a77' },
        dim: { fill: '#f6f7f4', stroke: '#dcdfd8' },
        group: { fill: '#f3f5f1', stroke: '#949b95' },
        target: { fill: '#fdf4dc', stroke: '#a86f05' },
      },
      edgeTones: {
        default: '#838b85',
        highlight: '#0e6e5c',
        dim: '#dcdfd8',
        back: '#c0392b',
        cross: '#7a55a8',
        typeOnly: '#c3c8c2',
      },
    },
    syntax: {
      comment: '#5c6861',
      keyword: '#7a3e9d',
      string: '#256b2a',
      number: '#a34a14',
      title: '#1f5c99',
      type: '#0b6b5e',
      attr: '#9e2a4b',
      meta: '#a12c22',
    },
    shadow: {
      sm: '0 1px 2px 0 rgb(26 30 28 / 0.05)',
      md: '0 2px 8px -2px rgb(26 30 28 / 0.08), 0 1px 2px 0 rgb(26 30 28 / 0.04)',
      lg: '0 18px 40px -16px rgb(26 30 28 / 0.25)',
    },
  },
  dark: {
    colors: {
      background: '#151816',
      foreground: '#e4e7e3',
      card: '#1c201e',
      'card-foreground': '#e4e7e3',
      popover: '#1f2421',
      'popover-foreground': '#e4e7e3',
      primary: '#5cc8b0',
      'primary-foreground': '#0b2420',
      secondary: '#252a27',
      'secondary-foreground': '#e4e7e3',
      muted: '#252a27',
      'muted-foreground': '#a3aba5',
      accent: '#173a33',
      'accent-foreground': '#b9e8dc',
      border: '#2e3431',
      input: '#6f7872',
      ring: '#5cc8b0',
      link: '#6dd3bb',
      'code-bg': '#181c1a',
      highlight: '#4a3f12',
      destructive: '#f08a7e',
      'destructive-foreground': '#2a0b07',
      success: '#6ccb8a',
      'success-soft': '#15301e',
      'success-strong': '#c2ebcf',
      warning: '#e8b84a',
      'warning-soft': '#33280c',
      'warning-strong': '#f6dfa3',
      danger: '#f08a7e',
      'danger-soft': '#3a1712',
      'danger-strong': '#f8c9c2',
      info: '#7db6e8',
      'info-soft': '#14283a',
      'info-strong': '#cbe2f6',
      note: '#2a230c',
      'note-border': '#9c7a1e',
      'note-foreground': '#f2dfa6',
    },
    chart: ['#5cc8b0', '#7db0ec', '#e2b53e', '#cc8bd6', '#ee9274', '#a9c760', '#9aa8c2', '#ec8daf'],
    diagram: {
      background: '#151816',
      grid: '#252a27',
      text: '#e4e7e3',
      muted: '#a3aba5',
      nodeFill: '#1c201e',
      nodeStroke: '#6f7872',
      groupFill: '#191d1b',
      edge: '#6f7872',
      tones: {
        default: { fill: '#1c201e', stroke: '#6f7872' },
        entry: { fill: '#14301f', stroke: '#6ccb8a' },
        cycle: { fill: '#3a1712', stroke: '#f08a7e' },
        focus: { fill: '#173a33', stroke: '#5cc8b0' },
        related: { fill: '#16302a', stroke: '#3fa38d' },
        dim: { fill: '#151816', stroke: '#262b28' },
        group: { fill: '#191d1b', stroke: '#5a625d' },
        target: { fill: '#33280c', stroke: '#e8b84a' },
      },
      edgeTones: {
        default: '#6f7872',
        highlight: '#5cc8b0',
        dim: '#262b28',
        back: '#f08a7e',
        cross: '#b79be0',
        typeOnly: '#3a413d',
      },
    },
    syntax: {
      comment: '#8e9891',
      keyword: '#cda4f0',
      string: '#9bd8a0',
      number: '#f0b07a',
      title: '#8ec1f0',
      type: '#6dd3bb',
      attr: '#f2a2b8',
      meta: '#f49e92',
    },
    shadow: {
      sm: '0 1px 2px 0 rgb(0 0 0 / 0.35)',
      md: '0 2px 8px -2px rgb(0 0 0 / 0.45), 0 1px 2px 0 rgb(0 0 0 / 0.3)',
      lg: '0 18px 40px -16px rgb(0 0 0 / 0.7)',
    },
  },
};

/** Theme-independent tokens. Spacing follows Tailwind's 4px step (`--spacing`). */
export const scale = {
  font: {
    sans: "'IBM Plex Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
    mono: "'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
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
    display: ['clamp(2.125rem, 3.2vw + 1.2rem, 3.5rem)', '1.06'],
  },
  spacing: '0.25rem',
  radius: { sm: '0.25rem', md: '0.375rem', lg: '0.5rem', xl: '0.75rem' },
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
