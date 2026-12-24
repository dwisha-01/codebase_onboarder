import { bounds, edgePath, type Diagram, type DiagramNode } from '@onboarder/diagrams';
import { useMemo, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, G, Marker, Path, Rect, Text as SvgText } from 'react-native-svg';
import { DIAGRAM_PALETTES, fitLabel, fitZoom, MAX_ZOOM, MIN_ZOOM } from '@/lib/diagram-palette';
import { FONTS, radius, spacing, useTheme } from '@/lib/theme';
import { Button, Text } from './ui';

const PAD = 24;

/**
 * Draws a shared diagram (packages/diagrams) like the web canvas: the same layout, colors and
 * labels. Scroll in both directions, zoom with the buttons, tap a box to select it.
 * Screen readers get the list views next to every canvas instead.
 */
export function DiagramCanvas({
  diagram,
  ariaLabel,
  selectedId,
  onNodePress,
  height = 420,
}: {
  diagram: Diagram;
  ariaLabel: string;
  selectedId?: string | null;
  onNodePress?: (node: DiagramNode) => void;
  height?: number;
}) {
  const { dark, colors } = useTheme();
  const palette = DIAGRAM_PALETTES[dark ? 'dark' : 'light'];
  const { width: screenWidth } = useWindowDimensions();
  const box = useMemo(() => bounds(diagram.nodes), [diagram.nodes]);
  const fullWidth = box.width + PAD * 2;
  const fullHeight = box.height + PAD * 2;
  const fit = fitZoom(fullWidth, screenWidth - spacing.lg * 2 - 2);
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fit;
  const byId = useMemo(() => new Map(diagram.nodes.map((n) => [n.id, n])), [diagram.nodes]);
  const groups = diagram.nodes.filter((n) => n.tone === 'group');
  const boxes = diagram.nodes.filter((n) => n.tone !== 'group');

  return (
    <View style={{ gap: spacing.sm }}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${ariaLabel}: ${diagram.nodes.length} boxes, ${diagram.edges.length} arrows. The list below has the same information.`}
        style={{
          height,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.lg,
          backgroundColor: palette.background,
          overflow: 'hidden',
        }}
      >
        <ScrollView nestedScrollEnabled contentContainerStyle={{ minHeight: height }}>
          <ScrollView horizontal nestedScrollEnabled>
            <Svg
              width={Math.max(fullWidth * scale, 1)}
              height={Math.max(fullHeight * scale, 1)}
              viewBox={`${box.x - PAD} ${box.y - PAD} ${fullWidth} ${fullHeight}`}
            >
              <Defs>
                {Object.entries(palette.edgeTones).map(([tone, color]) => (
                  <Marker
                    key={tone}
                    id={`arrow-${tone}`}
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <Path d="M0,0 L10,5 L0,10 z" fill={color} />
                  </Marker>
                ))}
              </Defs>
              {groups.map((g) => (
                <G key={g.id} testID={`node-${g.id}`}>
                  <Rect
                    x={g.x}
                    y={g.y}
                    width={g.width}
                    height={g.height}
                    rx={10}
                    fill={palette.groupFill}
                    stroke={g.id === selectedId ? colors.primary : palette.tones.group.stroke}
                    strokeDasharray="5 4"
                    onPress={onNodePress ? () => onNodePress(g) : undefined}
                  />
                  <SvgText
                    x={g.x + 10}
                    y={g.y + 18}
                    fill={palette.text}
                    fontSize={12}
                    fontFamily={FONTS.semibold}
                  >
                    {fitLabel(g.label, g.width)}
                  </SvgText>
                </G>
              ))}
              {diagram.edges.map((edge) => {
                const source = byId.get(edge.source);
                const target = byId.get(edge.target);
                if (!source || !target) return null;
                const { d, mid } = edgePath(source, target, diagram.direction);
                const color = palette.edgeTones[edge.tone];
                return (
                  <G key={edge.id}>
                    <Path
                      d={d}
                      stroke={color}
                      strokeWidth={edge.tone === 'highlight' ? 2.2 : 1.3}
                      strokeDasharray={edge.tone === 'typeOnly' ? '4 3' : undefined}
                      fill="none"
                      markerEnd={`url(#arrow-${edge.tone})`}
                    />
                    {edge.label ? (
                      <G>
                        <Rect
                          x={mid.x - edge.label.length * 3.6 - 4}
                          y={mid.y - 8}
                          width={edge.label.length * 7.2 + 8}
                          height={16}
                          rx={4}
                          fill={palette.background}
                        />
                        <SvgText
                          x={mid.x}
                          y={mid.y + 4}
                          fontSize={11}
                          fill={palette.muted}
                          textAnchor="middle"
                          fontFamily={FONTS.medium}
                        >
                          {edge.label}
                        </SvgText>
                      </G>
                    ) : null}
                  </G>
                );
              })}
              {boxes.map((node) => {
                const tone = palette.tones[node.tone];
                const selected = node.id === selectedId;
                return (
                  <G
                    key={node.id}
                    testID={`node-${node.id}`}
                    onPress={onNodePress ? () => onNodePress(node) : undefined}
                  >
                    <Rect
                      x={node.x}
                      y={node.y}
                      width={node.width}
                      height={node.height}
                      rx={8}
                      fill={tone.fill}
                      stroke={selected ? colors.primary : tone.stroke}
                      strokeWidth={selected || node.tone === 'focus' ? 2.5 : 1.2}
                    />
                    <SvgText
                      x={node.x + 10}
                      y={node.y + (node.sublabel ? 19 : node.height / 2 + 4)}
                      fill={node.tone === 'dim' ? palette.muted : palette.text}
                      fontSize={12.5}
                      fontFamily={FONTS.semibold}
                    >
                      {fitLabel(node.label, node.width)}
                    </SvgText>
                    {node.sublabel ? (
                      <SvgText
                        x={node.x + 10}
                        y={node.y + 35}
                        fill={palette.muted}
                        fontSize={11}
                        fontFamily={FONTS.regular}
                      >
                        {fitLabel(node.sublabel, node.width, 6.4)}
                      </SvgText>
                    ) : null}
                  </G>
                );
              })}
            </Svg>
          </ScrollView>
        </ScrollView>
      </View>
      <View
        style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', flexWrap: 'wrap' }}
      >
        <Button
          variant="outline"
          title="−"
          accessibilityLabel="Zoom out"
          disabled={scale <= MIN_ZOOM}
          onPress={() => setZoom(Math.max(MIN_ZOOM, scale / 1.4))}
        />
        <Button
          variant="outline"
          title="Fit"
          accessibilityLabel="Fit the diagram on screen"
          onPress={() => setZoom(null)}
        />
        <Button
          variant="outline"
          title="+"
          accessibilityLabel="Zoom in"
          disabled={scale >= MAX_ZOOM}
          onPress={() => setZoom(Math.min(MAX_ZOOM, scale * 1.4))}
        />
        <Text size="sm" tone="muted">
          {Math.round(scale * 100)}% · scroll to move around
        </Text>
      </View>
    </View>
  );
}
