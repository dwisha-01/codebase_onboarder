import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Download, FileJson, Image as ImageIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button } from '@/components/ui/button';
import {
  diagramExport,
  downloadBlob,
  exportFilename,
  labelZoom,
  layoutKey,
  PALETTES,
  svgToPng,
  toSvg,
  type Diagram,
  type DiagramExport,
  type DiagramNode,
} from '@/lib/diagram';
import { languageColor } from '@/lib/language-colors';
import { useDiagramTheme } from '@/lib/use-diagram-theme';
import { cn } from '@/lib/utils';

type FileNodeData = {
  label: string;
  sublabel?: string;
  badges?: string[];
  language?: string | null;
  tone: DiagramNode['tone'];
  direction: 'LR' | 'TB';
  isGroup: boolean;
  colors: { fill: string; stroke: string };
};

/** Tones that matter even when zoomed far out: their labels always stay visible. */
const KEY_TONES = new Set<DiagramNode['tone']>(['entry', 'focus', 'target', 'cycle']);

function FileNode({ data, selected }: NodeProps<Node<FileNodeData>>) {
  const horizontal = data.direction === 'LR';
  const emphasis = data.tone === 'focus' || data.tone === 'target' || selected;
  // Role markers (entry, cycle n) come first so truncation never hides them; the language is
  // also shown by the colored edge, so it goes last.
  const meta = [...(data.badges ?? []), data.sublabel, data.language].filter(Boolean).join(' · ');
  return (
    <div
      className={cn(
        'diagram-node relative h-full w-full rounded-lg border text-left shadow-sm',
        data.isGroup && 'rounded-xl border-dashed',
        selected && !data.isGroup && 'ring-ring ring-2 ring-offset-1 ring-offset-(--background)',
      )}
      style={{
        background: data.colors.fill,
        borderColor: data.colors.stroke,
        borderWidth: emphasis && !data.isGroup ? 2 : 1,
      }}
      data-key={KEY_TONES.has(data.tone) || selected ? 'true' : undefined}
      title={data.sublabel ? `${data.sublabel}/${data.label}` : data.label}
    >
      <Handle
        type="target"
        position={horizontal ? Position.Left : Position.Top}
        className="!opacity-0"
        isConnectable={false}
      />
      {data.language && !data.isGroup && (
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-1 w-1 rounded-full"
          style={{ background: languageColor(data.language) }}
        />
      )}
      <div
        className={cn(
          'flex h-full min-w-0 flex-col justify-center px-2.5 py-1',
          data.language && 'pl-3.5',
        )}
      >
        <div
          className={cn(
            'diagram-label truncate text-xs font-medium',
            data.tone === 'dim' ? 'text-(--diagram-muted)' : 'text-(--diagram-text)',
            data.isGroup && 'text-sm font-semibold',
          )}
        >
          {data.label}
        </div>
        {meta && (
          <div className="diagram-text truncate text-[10px] text-(--diagram-muted)">{meta}</div>
        )}
      </div>
      <Handle
        type="source"
        position={horizontal ? Position.Right : Position.Bottom}
        className="!opacity-0"
        isConnectable={false}
      />
    </div>
  );
}

const nodeTypes = { file: FileNode };
const FIT_OPTIONS = { padding: 0.12, maxZoom: 1.2 };

/**
 * Re-fits the viewport when the layout changes (new filters) or the canvas gets much narrower or
 * wider (a details panel opens beside it), but not when only the selection changes.
 */
function FitOnLayoutChange({ layoutKey, widthBucket }: { layoutKey: string; widthBucket: number }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const frame = requestAnimationFrame(() => void fitView(FIT_OPTIONS));
    return () => cancelAnimationFrame(frame);
  }, [layoutKey, widthBucket, fitView]);
  return null;
}

/** Above this many nodes only the visible part of the graph is rendered (keeps panning smooth). */
const VIRTUALIZE_THRESHOLD = 120;
export interface DiagramCanvasProps {
  diagram: Diagram;
  ariaLabel: string;
  selectedNodeId?: string | null;
  onNodeSelect?: (node: DiagramNode | null) => void;
  onEdgeSelect?: (edgeId: string | null) => void;
  className?: string;
}

export function DiagramCanvas({
  diagram,
  ariaLabel,
  selectedNodeId,
  onNodeSelect,
  onEdgeSelect,
  className,
}: DiagramCanvasProps) {
  const theme = useDiagramTheme();
  const palette = PALETTES[theme];
  const byId = useMemo(() => new Map(diagram.nodes.map((n) => [n.id, n])), [diagram]);
  const wrapper = useRef<HTMLDivElement>(null);
  // Width in steps of 80px, so the diagram re-centers when a details panel opens beside it.
  const [widthBucket, setWidthBucket] = useState(0);
  useEffect(() => {
    const element = wrapper.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidthBucket(Math.round(element.clientWidth / 80)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Zoomed out, labels are counter-scaled so they keep a readable size on screen; secondary
  // text is hidden. Set directly on the element, so zooming does not re-render React.
  const setZoom = (zoom: number) => {
    const el = wrapper.current;
    if (!el) return;
    const { bucket, scale } = labelZoom(zoom);
    el.dataset.zoom = bucket;
    el.style.setProperty('--label-scale', String(scale));
  };

  // React Flow labels its zoom panel without a role, which screen readers ignore (and axe
  // reports); make it a labelled group.
  useEffect(() => {
    wrapper.current?.querySelector('.react-flow__controls')?.setAttribute('role', 'group');
  });

  const nodes = useMemo<Node<FileNodeData>[]>(
    () =>
      diagram.nodes.map((n) => {
        const parent = n.parentId ? byId.get(n.parentId) : undefined;
        return {
          id: n.id,
          type: 'file',
          position: parent ? { x: n.x - parent.x, y: n.y - parent.y } : { x: n.x, y: n.y },
          ...(parent ? { parentId: parent.id, extent: 'parent' as const } : {}),
          width: n.width,
          height: n.height,
          selected: n.id === selectedNodeId,
          draggable: false,
          ariaLabel: [n.sublabel ? `${n.sublabel}/${n.label}` : n.label, ...(n.badges ?? [])].join(
            ', ',
          ),
          data: {
            label: n.label,
            sublabel: n.sublabel,
            badges: n.badges,
            language: n.language,
            tone: n.tone,
            direction: diagram.direction,
            isGroup: n.tone === 'group',
            colors: palette.tones[n.tone],
          },
        };
      }),
    [diagram, byId, selectedNodeId, palette],
  );

  const edges = useMemo<Edge[]>(
    () =>
      diagram.edges.map((e) => {
        const color = palette.edgeTones[e.tone];
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.label,
          focusable: !!onEdgeSelect,
          selectable: !!onEdgeSelect,
          markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
          style: {
            stroke: color,
            strokeWidth: e.tone === 'highlight' ? 2.2 : 1.3,
            strokeDasharray:
              e.tone === 'cross' || e.tone === 'back' || e.tone === 'typeOnly' ? '5 4' : undefined,
          },
          labelStyle: { fill: palette.text, fontSize: 11 },
          labelBgStyle: { fill: palette.background },
          zIndex: e.tone === 'highlight' ? 1 : 0,
        };
      }),
    [diagram, palette, onEdgeSelect],
  );

  return (
    <div
      ref={wrapper}
      className={cn(
        'diagram-canvas h-[60vh] min-h-80 w-full overflow-hidden rounded-xl border border-border',
        className,
      )}
      style={
        {
          background: palette.background,
          '--diagram-text': palette.text,
          '--diagram-muted': palette.muted,
        } as CSSProperties
      }
      role="group"
      aria-label={ariaLabel}
      onKeyDown={(event) => {
        // Enter or Space on a focused file (Tab moves between them) selects it, like a click.
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const target = event.target as HTMLElement;
        const nodeId = target.closest('.react-flow__node')?.getAttribute('data-id');
        if (nodeId && target.classList.contains('react-flow__node')) {
          event.preventDefault();
          onNodeSelect?.(byId.get(nodeId) ?? null);
          return;
        }
        const edgeId = target.closest('.react-flow__edge')?.getAttribute('data-id');
        if (edgeId && onEdgeSelect) {
          event.preventDefault();
          onEdgeSelect(edgeId);
        }
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={FIT_OPTIONS}
        minZoom={0.05}
        maxZoom={2.5}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable
        edgesFocusable={!!onEdgeSelect}
        elementsSelectable
        onlyRenderVisibleElements={diagram.nodes.length > VIRTUALIZE_THRESHOLD}
        onNodeClick={(_, node) => onNodeSelect?.(byId.get(node.id) ?? null)}
        onEdgeClick={(_, edge) => onEdgeSelect?.(edge.id)}
        onPaneClick={() => {
          onNodeSelect?.(null);
          onEdgeSelect?.(null);
        }}
        onInit={(instance) => setZoom(instance.getZoom())}
        onMove={(_, viewport) => setZoom(viewport.zoom)}
        forceColorMode={theme}
        ariaLabelConfig={{
          'node.a11yDescription.default': 'Press Enter to select this file and show its details.',
        }}
      >
        <FitOnLayoutChange layoutKey={layoutKey(diagram)} widthBucket={widthBucket} />
        <Background gap={18} size={1} color={palette.grid} />
        <Controls showInteractive={false} aria-label="Zoom controls" />
        {/* A minimap only helps when the diagram is bigger than the screen; on small ones it covers boxes. */}
        {diagram.nodes.length > 12 && diagram.nodes.length <= 400 && (
          <MiniMap
            pannable
            zoomable
            ariaLabel="Overview of the whole diagram"
            className="!hidden sm:!block"
            nodeColor={(n) => palette.tones[(n.data as FileNodeData).tone].stroke}
            bgColor={palette.background}
            maskColor={`color-mix(in srgb, ${palette.background} 65%, transparent)`}
          />
        )}
      </ReactFlow>
    </div>
  );
}

/** Export buttons shared by every diagram: JSON (the data shown), SVG and PNG (whole diagram, 2x). */
export function DiagramExportBar({
  diagram,
  data,
  repository,
  name,
}: {
  diagram: Diagram;
  data: Omit<DiagramExport, 'format' | 'version' | 'exportedAt'>;
  repository: string | null;
  name: string;
}) {
  const theme = useDiagramTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const exportJson = () =>
    downloadBlob(
      exportFilename(repository, name, 'json'),
      new Blob([JSON.stringify(diagramExport(data), null, 2)], { type: 'application/json' }),
    );
  const exportSvg = () => {
    const { svg } = toSvg(diagram, theme);
    downloadBlob(
      exportFilename(repository, name, 'svg'),
      new Blob([svg], { type: 'image/svg+xml' }),
    );
  };
  const exportPng = async () => {
    setBusy(true);
    setError(null);
    try {
      const { svg, width, height } = toSvg(diagram, theme);
      downloadBlob(exportFilename(repository, name, 'png'), await svgToPng(svg, width, height, 2));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PNG export failed.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label="Export this diagram"
    >
      <span className="text-muted-foreground mr-1 text-xs">Export</span>
      <Button
        variant="outline"
        size="sm"
        onClick={exportJson}
        disabled={diagram.nodes.length === 0}
      >
        <FileJson aria-hidden="true" /> JSON
      </Button>
      <Button variant="outline" size="sm" onClick={exportSvg} disabled={diagram.nodes.length === 0}>
        <Download aria-hidden="true" /> SVG
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void exportPng()}
        disabled={diagram.nodes.length === 0 || busy}
      >
        <ImageIcon aria-hidden="true" /> PNG
      </Button>
      {error && (
        <span role="alert" className="text-destructive text-xs">
          {error}
        </span>
      )}
    </div>
  );
}

type LegendTone = DiagramNode['tone'] | 'cycleEdge' | 'crossEdge' | 'typeEdge';
const EDGE_LEGEND = { cycleEdge: 'back', crossEdge: 'cross', typeEdge: 'typeOnly' } as const;

/**
 * Legend for node and edge styles, drawn with the same tokens as the diagram. Every entry has a
 * text label, and node meaning is also written on the nodes (entry, cycle n), so nothing relies on
 * color alone. Pass `languages` to explain the colored edge on file nodes.
 */
export function DiagramLegend({
  items,
  languages,
}: {
  items: { tone: LegendTone; label: string }[];
  languages?: string[];
}) {
  const palette = PALETTES[useDiagramTheme()];
  return (
    <ul
      className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"
      aria-label="Legend"
    >
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.tone in EDGE_LEGEND ? (
            <svg aria-hidden="true" width="22" height="6" className="shrink-0">
              <line
                x1="1"
                y1="3"
                x2="21"
                y2="3"
                strokeWidth="2"
                strokeDasharray="4 3"
                stroke={palette.edgeTones[EDGE_LEGEND[item.tone as keyof typeof EDGE_LEGEND]]}
              />
            </svg>
          ) : (
            <span
              aria-hidden="true"
              className="inline-block size-3 shrink-0 rounded-sm border"
              style={{
                background: palette.tones[item.tone as DiagramNode['tone']].fill,
                borderColor: palette.tones[item.tone as DiagramNode['tone']].stroke,
                borderWidth: item.tone === 'focus' || item.tone === 'target' ? 2 : 1,
              }}
            />
          )}
          {item.label}
        </li>
      ))}
      {languages && languages.length > 0 && (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Left edge = language:</span>
          {languages.slice(0, 8).map((language) => (
            <span key={language} className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-1 rounded-full"
                style={{ background: languageColor(language) }}
              />
              {language}
            </span>
          ))}
        </li>
      )}
    </ul>
  );
}
