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

// Clean warm palette: white page, sand surfaces, warm ink and one orange accent; blue for information;
// a yellow marker for "start here" and highlighted lines.
export const palette: Record<ThemeName, Palette> = {
  light: {
    colors: {
      background: '#ffffff',
      foreground: '#1f1a17',
      card: '#ffffff',
      'card-foreground': '#1f1a17',
      popover: '#ffffff',
      'popover-foreground': '#1f1a17',
      primary: '#c2410c',
      'primary-foreground': '#ffffff',
      secondary: '#faf7f4',
      'secondary-foreground': '#1f1a17',
      muted: '#faf7f4',
      'muted-foreground': '#655c56',
      accent: '#fff1e6',
      'accent-foreground': '#9a3412',
      border: '#ece6e0',
      input: '#968a82',
      ring: '#2a5f9e',
      link: '#b93d0b',
      'code-bg': '#faf7f4',
      highlight: '#fff0bf',
      destructive: '#b42318',
      'destructive-foreground': '#ffffff',
      success: '#2b7448',
      'success-soft': '#e6f4ec',
      'success-strong': '#17462a',
      warning: '#9a5a06',
      'warning-soft': '#fdf0d6',
      'warning-strong': '#653904',
      danger: '#b42318',
      'danger-soft': '#fde6e3',
      'danger-strong': '#7a1a12',
      info: '#2a5f9e',
      'info-soft': '#e6eff9',
      'info-strong': '#173c66',
      note: '#fff6dc',
      'note-border': '#d9a425',
      'note-foreground': '#5e4306',
    },
    chart: ['#c2410c', '#2c6cb0', '#1c7a6c', '#946600', '#8b3a8f', '#5d7322', '#5a6478', '#b23a68'],
    diagram: {
      background: '#fdfcfa',
      grid: '#efe8e1',
      text: '#2a211c',
      muted: '#6b5c53',
      nodeFill: '#ffffff',
      nodeStroke: '#9a877b',
      groupFill: '#fbf4ee',
      edge: '#9a877b',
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
    syntax: {
      comment: '#6e6158',
      keyword: '#8b3a8f',
      string: '#2b6b34',
      number: '#a3470f',
      title: '#2a5f9e',
      type: '#1c6f63',
      attr: '#a52f4f',
      meta: '#a83b12',
    },
    shadow: {
      sm: '0 1px 2px 0 rgb(74 44 28 / 0.06)',
      md: '0 2px 10px -2px rgb(74 44 28 / 0.10), 0 1px 2px 0 rgb(74 44 28 / 0.05)',
      lg: '0 18px 40px -16px rgb(74 44 28 / 0.28)',
    },
  },
  dark: {
    colors: {
      background: '#1c1714',
      foreground: '#f3eae4',
      card: '#241e1a',
      'card-foreground': '#f3eae4',
      popover: '#2a231f',
      'popover-foreground': '#f3eae4',
      primary: '#fb923c',
      'primary-foreground': '#2a1205',
      secondary: '#2e2622',
      'secondary-foreground': '#f3eae4',
      muted: '#2e2622',
      'muted-foreground': '#bba99f',
      accent: '#3d2614',
      'accent-foreground': '#ffd8b8',
      border: '#3a302b',
      input: '#806e63',
      ring: '#8ab8f0',
      link: '#fdab6a',
      'code-bg': '#201a17',
      highlight: '#4a3a10',
      destructive: '#ff8a80',
      'destructive-foreground': '#2a0b07',
      success: '#72cf98',
      'success-soft': '#16301f',
      'success-strong': '#c5eed4',
      warning: '#f2b84b',
      'warning-soft': '#36280b',
      'warning-strong': '#f8dfa6',
      danger: '#ff8a80',
      'danger-soft': '#3d1714',
      'danger-strong': '#ffcbc5',
      info: '#8ab8f0',
      'info-soft': '#16263b',
      'info-strong': '#cfe2f8',
      note: '#2e2410',
      'note-border': '#a07a1e',
      'note-foreground': '#f5dfa6',
    },
    chart: ['#fb923c', '#7fb0ec', '#5cc8b0', '#e2b53e', '#cc8bd6', '#a9c760', '#a3aec4', '#ec8daf'],
    diagram: {
      background: '#1c1714',
      grid: '#2e2622',
      text: '#f3eae4',
      muted: '#bba99f',
      nodeFill: '#241e1a',
      nodeStroke: '#806e63',
      groupFill: '#211b18',
      edge: '#806e63',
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
    syntax: {
      comment: '#a39288',
      keyword: '#d8a6e8',
      string: '#a3d9a5',
      number: '#f3b27c',
      title: '#93c2f2',
      type: '#76d1bc',
      attr: '#f4a5bb',
      meta: '#ffa48c',
    },
    shadow: {
      sm: '0 1px 2px 0 rgb(0 0 0 / 0.35)',
      md: '0 2px 10px -2px rgb(0 0 0 / 0.45), 0 1px 2px 0 rgb(0 0 0 / 0.3)',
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
