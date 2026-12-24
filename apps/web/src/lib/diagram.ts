import { notify } from './notify';
import { palette, type DiagramTokens } from '@/design/tokens';
import { bounds, CHAR_WIDTH, edgePath, type Diagram, type EdgeTone } from '@onboarder/diagrams';

// The layout and the diagram model are shared with the mobile app (packages/diagrams).
export * from '@onboarder/diagrams';

// --- Theme ------------------------------------------------------------------------------------

/** Diagram colors come from the design tokens (src/design/tokens.ts), so canvas and exports match. */
export type DiagramPalette = DiagramTokens;

export const PALETTES: Record<'light' | 'dark', DiagramPalette> = {
  light: palette.light.diagram,
  dark: palette.dark.diagram,
};

// --- SVG export -------------------------------------------------------------------------------

export function escapeXml(text: string): string {
  return text.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
}

function fit(text: string, width: number, charWidth = CHAR_WIDTH): string {
  const max = Math.max(3, Math.floor((width - 16) / charWidth));
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const PADDING = 24;
const HEADER = 56;

/** The whole diagram as a standalone SVG document, in the given theme. */
export function toSvg(
  diagram: Diagram,
  theme: 'light' | 'dark',
): { svg: string; width: number; height: number } {
  const p = PALETTES[theme];
  const b = bounds(diagram.nodes);
  const width = Math.max(480, Math.ceil(b.width + PADDING * 2));
  const height = Math.ceil(b.height + PADDING * 2 + HEADER);
  const ox = PADDING - b.x;
  const oy = PADDING + HEADER - b.y;
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif">`,
    `<title>${escapeXml(diagram.title)}</title>`,
    `<defs>${(Object.entries(p.edgeTones) as [EdgeTone, string][])
      .map(
        ([tone, color]) =>
          `<marker id="arrow-${tone}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker>`,
      )
      .join('')}</defs>`,
    `<rect width="100%" height="100%" fill="${p.background}"/>`,
    `<text x="${PADDING}" y="26" font-size="15" font-weight="600" fill="${p.text}">${escapeXml(fit(diagram.title, width - PADDING * 2, 8))}</text>`,
    `<text x="${PADDING}" y="45" font-size="11" fill="${p.muted}">${escapeXml(fit(diagram.note, width - PADDING * 2, 6))}</text>`,
    `<g transform="translate(${ox},${oy})">`,
  );
  // Groups first (behind), then edges, then nodes on top.
  const groups = diagram.nodes.filter((n) => n.tone === 'group');
  const others = diagram.nodes.filter((n) => n.tone !== 'group');
  for (const n of groups) {
    out.push(
      `<g><rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="${p.tones.group.fill}" stroke="${p.tones.group.stroke}" stroke-dasharray="4 3"/>`,
      `<text x="${n.x + 12}" y="${n.y + 20}" font-size="12" font-weight="600" fill="${p.text}">${escapeXml(fit(n.label, n.width))}</text>`,
      n.sublabel
        ? `<text x="${n.x + 12}" y="${n.y + 36}" font-size="10" fill="${p.muted}">${escapeXml(fit(n.sublabel, n.width, 6))}</text>`
        : '',
      '</g>',
    );
  }
  for (const e of diagram.edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || !t) continue;
    const { d, mid } = edgePath(s, t, diagram.direction);
    const color = p.edgeTones[e.tone];
    const dash =
      e.tone === 'cross' || e.tone === 'back' || e.tone === 'typeOnly'
        ? ' stroke-dasharray="5 4"'
        : '';
    out.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="${e.tone === 'highlight' ? 2 : 1.3}"${dash} marker-end="url(#arrow-${e.tone})"/>`,
    );
    if (e.label) {
      const w = e.label.length * 6.5 + 10;
      out.push(
        `<rect x="${mid.x - w / 2}" y="${mid.y - 9}" width="${w}" height="18" rx="9" fill="${p.background}" stroke="${color}"/>`,
        `<text x="${mid.x}" y="${mid.y + 4}" font-size="10" text-anchor="middle" fill="${p.text}">${escapeXml(e.label)}</text>`,
      );
    }
  }
  for (const n of others) {
    const tone = p.tones[n.tone];
    const badges = n.badges?.length ? ` · ${n.badges.join(' · ')}` : '';
    out.push(
      `<g><rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="8" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="${n.tone === 'default' || n.tone === 'dim' ? 1 : 2}"/>`,
      `<text x="${n.x + 10}" y="${n.y + (n.sublabel ? 20 : n.height / 2 + 4)}" font-size="12" font-weight="500" fill="${n.tone === 'dim' ? p.muted : p.text}">${escapeXml(fit(n.label, n.width))}</text>`,
      n.sublabel || badges
        ? `<text x="${n.x + 10}" y="${n.y + 38}" font-size="10" fill="${p.muted}">${escapeXml(fit(`${n.sublabel ?? ''}${badges}`.replace(/^ · /, ''), n.width, 6))}</text>`
        : '',
      '</g>',
    );
  }
  out.push('</g></svg>');
  return { svg: out.filter(Boolean).join('\n'), width, height };
}

/** Rasterizes the SVG at `scale` (2x by default) to a PNG blob. Browser only. */
export async function svgToPng(
  svg: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The diagram could not be rendered as an image.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    // Browsers cap canvas size (about 16k px per side); shrink the scale for huge diagrams.
    const safeScale = Math.min(scale, 16_000 / width, 16_000 / height);
    canvas.width = Math.round(width * safeScale);
    canvas.height = Math.round(height * safeScale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot export PNG images.');
    context.scale(safeScale, safeScale);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed.'))),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

// --- JSON export --------------------------------------------------------------------------------

export const EXPORT_FORMAT = 'codebase-onboarder/diagram';

export interface DiagramExport {
  format: typeof EXPORT_FORMAT;
  version: 1;
  diagram:
    | 'dependency-graph'
    | 'execution-flow'
    | 'module-map'
    | 'layers'
    | 'packages'
    | 'impact'
    | 'symbol-impact';
  analysisId: string;
  repository: string | null;
  exportedAt: string;
  note: string;
  /** Filters and settings that produced this view. */
  settings: Record<string, unknown>;
  /** The data shown: API records for the visible nodes and edges. */
  nodes: unknown[];
  edges: unknown[];
}

export function diagramExport(
  input: Omit<DiagramExport, 'format' | 'version' | 'exportedAt'>,
  now = new Date(),
): DiagramExport {
  return { format: EXPORT_FORMAT, version: 1, exportedAt: now.toISOString(), ...input };
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`Downloaded ${filename}`);
}

export function exportFilename(
  repository: string | null,
  diagram: string,
  extension: string,
): string {
  const base = `${repository ?? 'repository'}-${diagram}`.replace(/[^A-Za-z0-9._-]+/g, '-');
  return `${base}.${extension}`;
}
