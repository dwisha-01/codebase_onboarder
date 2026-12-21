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
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  diagramExport,
  downloadBlob,
  exportFilename,
  layoutKey,
  PALETTES,
  svgToPng,
  toSvg,
  type Diagram,
  type DiagramExport,
  type DiagramNode,
} from '@/lib/diagram';
import { useDiagramTheme } from '@/lib/use-diagram-theme';
import { cn } from '@/lib/utils';

type FileNodeData = {
  label: string;
  sublabel?: string;
  badges?: string[];
  tone: DiagramNode['tone'];
  direction: 'LR' | 'TB';
  isGroup: boolean;
};

const TONE_CLASSES: Record<DiagramNode['tone'], string> = {
  default: 'border-border bg-card',
  entry: 'border-emerald-600 bg-emerald-50 dark:border-emerald-400 dark:bg-emerald-950',
  cycle: 'border-red-600 bg-red-50 dark:border-red-400 dark:bg-red-950',
  focus: 'border-sky-600 bg-sky-100 ring-2 ring-sky-500/40 dark:border-sky-400 dark:bg-sky-950',
  related: 'border-sky-400 bg-sky-50 dark:border-sky-500 dark:bg-sky-950/60',
  dim: 'border-border/60 bg-muted/60 text-muted-foreground opacity-60',
  group: 'border-dashed border-slate-400 bg-slate-50/80 dark:border-slate-600 dark:bg-slate-900/60',
  target: 'border-amber-600 bg-amber-50 dark:border-amber-400 dark:bg-amber-950',
};

function FileNode({ data, selected }: NodeProps<Node<FileNodeData>>) {
  const horizontal = data.direction === 'LR';
  return (
    <div
      className={cn(
        'h-full w-full rounded-lg border px-2.5 py-1.5 text-left shadow-xs',
        TONE_CLASSES[data.tone],
        selected && !data.isGroup && 'ring-ring ring-2',
        data.isGroup && 'rounded-xl',
      )}
      title={data.sublabel ? `${data.sublabel}/${data.label}` : data.label}
    >
      <Handle
        type="target"
        position={horizontal ? Position.Left : Position.Top}
        className="!opacity-0"
        isConnectable={false}
      />
      <div className={cn('truncate text-xs font-medium', data.isGroup && 'text-sm font-semibold')}>
        {data.label}
      </div>
      {(data.sublabel || data.badges?.length) && (
        <div className="text-muted-foreground truncate text-[10px]">
          {[data.sublabel, ...(data.badges ?? [])].filter(Boolean).join(' · ')}
        </div>
      )}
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

/** Re-fits the viewport when the layout changes (new filters), but not when only the selection changes. */
function FitOnLayoutChange({ layoutKey }: { layoutKey: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const frame = requestAnimationFrame(() => void fitView(FIT_OPTIONS));
    return () => cancelAnimationFrame(frame);
  }, [layoutKey, fitView]);
  return null;
}

/** Above this many nodes only the visible part of the graph is rendered (keeps panning smooth). */
const VIRTUALIZE_THRESHOLD = 120;
/** Below this zoom level node text is hidden. */
const FAR_ZOOM = 0.35;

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
  // Far zoomed out, node text is unreadable and costly to paint: hide it via a data attribute
  // (set directly on the element, so zooming does not re-render React).
  const setZoom = (zoom: number) => {
    if (wrapper.current) wrapper.current.dataset.zoom = zoom < FAR_ZOOM ? 'far' : 'near';
  };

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
            tone: n.tone,
            direction: diagram.direction,
            isGroup: n.tone === 'group',
          },
        };
      }),
    [diagram, byId, selectedNodeId],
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
        'diagram-canvas bg-background h-[60vh] min-h-80 w-full overflow-hidden rounded-lg border',
        className,
      )}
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
        <FitOnLayoutChange layoutKey={layoutKey(diagram)} />
        <Background gap={18} size={1} />
        <Controls showInteractive={false} aria-label="Zoom controls" />
        {diagram.nodes.length <= 400 && (
          <MiniMap
            pannable
            zoomable
            ariaLabel="Overview of the whole diagram"
            className="!hidden sm:!block"
            nodeColor={(n) => palette.tones[(n.data as FileNodeData).tone].stroke}
            maskColor={theme === 'dark' ? 'rgba(0,0,0,0.6)' : 'rgba(240,240,240,0.6)'}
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

/** Small legend explaining node and edge colours. */
export function DiagramLegend({
  items,
}: {
  items: { tone: DiagramNode['tone'] | 'cycleEdge' | 'crossEdge' | 'typeEdge'; label: string }[];
}) {
  return (
    <ul
      className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs"
      aria-label="Legend"
    >
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.tone === 'cycleEdge' || item.tone === 'crossEdge' || item.tone === 'typeEdge' ? (
            <span
              aria-hidden="true"
              className={cn(
                'inline-block w-5 border-t-2 border-dashed',
                item.tone === 'cycleEdge'
                  ? 'border-red-500'
                  : item.tone === 'crossEdge'
                    ? 'border-violet-400'
                    : 'border-slate-400',
              )}
            />
          ) : (
            <span
              aria-hidden="true"
              className={cn('inline-block size-3 rounded-sm border', TONE_CLASSES[item.tone])}
            />
          )}
          {item.label}
        </li>
      ))}
    </ul>
  );
}
