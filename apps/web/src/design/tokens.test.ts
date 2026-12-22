import { describe, expect, it } from 'vitest';
import { palette, tokensCss, type ThemeName } from './tokens';

/** WCAG 2.x contrast ratio of two #rrggbb colors. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b2!);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const THEMES: ThemeName[] = ['light', 'dark'];

describe.each(THEMES)('%s theme contrast', (theme) => {
  const p = palette[theme];
  const c = p.colors;
  const text: [string, string, string][] = [
    ['foreground', c.foreground, c.background],
    ['card text', c['card-foreground'], c.card],
    ['muted text on background', c['muted-foreground'], c.background],
    ['muted text on card', c['muted-foreground'], c.card],
    ['muted text on muted', c['muted-foreground'], c.muted],
    ['primary button', c['primary-foreground'], c.primary],
    ['secondary button', c['secondary-foreground'], c.secondary],
    ['accent', c['accent-foreground'], c.accent],
    ['link', c.link, c.background],
    ['link on card', c.link, c.card],
    ['link on muted', c.link, c.muted],
    ['destructive text', c.destructive, c.background],
    ['destructive button', c['destructive-foreground'], c.destructive],
    ['success badge', c['success-strong'], c['success-soft']],
    ['warning badge', c['warning-strong'], c['warning-soft']],
    ['danger badge', c['danger-strong'], c['danger-soft']],
    ['info badge', c['info-strong'], c['info-soft']],
    ['note', c['note-foreground'], c.note],
    ['code', c.foreground, c['code-bg']],
    ['highlighted line', c.foreground, c.highlight],
    ...Object.entries(p.syntax).map(([k, v]): [string, string, string] => [
      `syntax ${k}`,
      v,
      c['code-bg'],
    ]),
    ...Object.entries(p.diagram.tones).map(([k, t]): [string, string, string] => [
      `diagram text on ${k}`,
      p.diagram.text,
      t.fill,
    ]),
    ...Object.entries(p.diagram.tones).map(([k, t]): [string, string, string] => [
      `diagram secondary text on ${k}`,
      p.diagram.muted,
      t.fill,
    ]),
  ];
  it.each(text)('%s is readable (4.5:1)', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  const graphics: [string, string, string][] = [
    ['focus ring', c.ring, c.background],
    ['form field border', c.input, c.background],
    ['success icon', c.success, c.background],
    ['warning icon', c.warning, c.background],
    ['danger icon', c.danger, c.background],
    ['info icon', c.info, c.background],
    ...p.chart.map((col, i): [string, string, string] => [
      `chart color ${i + 1}`,
      col,
      c.background,
    ]),
    ...(['default', 'entry', 'cycle', 'focus', 'target'] as const).map(
      (k): [string, string, string] => [
        `diagram ${k} outline`,
        p.diagram.tones[k].stroke,
        p.diagram.background,
      ],
    ),
    ...(['default', 'highlight', 'back', 'cross'] as const).map((k): [string, string, string] => [
      `diagram ${k} edge`,
      p.diagram.edgeTones[k],
      p.diagram.background,
    ]),
  ];
  it.each(graphics)('%s is visible (3:1)', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });
});

describe('tokens', () => {
  it('defines the same names in both themes', () => {
    expect(Object.keys(palette.dark.colors).sort()).toEqual(
      Object.keys(palette.light.colors).sort(),
    );
    expect(palette.dark.chart).toHaveLength(palette.light.chart.length);
  });

  it('emits CSS variables for both themes', () => {
    const css = tokensCss();
    expect(css).toContain(':root, .light {');
    expect(css).toContain('.dark {');
    expect(css).toContain(`--primary: ${palette.light.colors.primary};`);
    expect(css).toContain(`--primary: ${palette.dark.colors.primary};`);
    expect(css).toContain('--success-soft:');
    expect(css).toContain('--syntax-keyword:');
    expect(css).toContain('--duration-base:');
  });
});
