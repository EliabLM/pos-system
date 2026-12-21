import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { BarChart as GiftedBarChart, LineChart as GiftedLineChart } from 'react-native-gifted-charts';

import { useColors, type SeriesColor } from '@/ui/theme';
import { BAR_GAP, chartScale, EDGE, groupedBars } from './scale';

export interface ChartPoint {
  label: string;
  value: number;
}

export interface ChartSeries {
  name: string;
  color: SeriesColor;
  values: number[];
  dashed?: boolean;
  filled?: boolean;
}

type ChartData = { points: ChartPoint[] } | { labels: string[]; series: ChartSeries[] };

type ChartProps = ChartData & {
  formatValue: (value: number) => string;
  formatAxis?: (value: number) => string;
  axisMax?: number;
  accessibilityLabel: string;
  emptyText?: string;
  height?: number;
};

interface Line {
  name?: string;
  color: string;
  values: number[];
  dashed?: boolean;
  filled?: boolean;
}

const SECTIONS = 3;
const AXIS_WIDTH = 52;
const FALLBACK_WIDTH = 300;
const MAX_AXIS_LABELS = 5;
const DAY_WIDTH = 56;

function useChart(props: ChartProps) {
  const colors = useColors();
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const labels = 'points' in props ? props.points.map((point) => point.label) : props.labels;
  const lines: Line[] =
    'points' in props
      ? [{ color: colors.primary, values: props.points.map((point) => point.value) }]
      : props.series.map(({ color, ...series }) => ({ ...series, color: colors.series[color] }));
  const scale = chartScale(lines.flatMap((line) => line.values), SECTIONS, props.formatAxis, props.axisMax);
  const every = Math.max(1, Math.ceil(labels.length / MAX_AXIS_LABELS));
  const plot = Math.max(120, width - AXIS_WIDTH - 8);
  return {
    labels,
    axis: labels.map((label, index) => (index % every === 0 ? label : '')),
    lines,
    plot,
    onLayout: (event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width)),
    shared: {
      height: props.height ?? 140,
      width: plot,
      maxValue: scale.max,
      mostNegativeValue: scale.lowest,
      noOfSections: SECTIONS,
      noOfSectionsBelowXAxis: scale.below,
      xAxisLabelsAtBottom: scale.below > 0,
      yAxisLabelTexts: scale.labels,
      yAxisLabelWidth: AXIS_WIDTH,
      yAxisTextStyle: { color: colors.textMuted, fontSize: 11 },
      yAxisThickness: 0,
      xAxisColor: colors.border,
      rulesColor: colors.border,
      initialSpacing: EDGE,
      endSpacing: EDGE,
      disableScroll: true,
      animationDuration: 0,
    },
  };
}

type Chart = ReturnType<typeof useChart>;

const spoken = ({ labels, lines }: Chart, { formatValue, accessibilityLabel }: ChartProps) =>
  `${accessibilityLabel}. ${labels
    .map((label, index) => {
      const values = lines.map(({ name, values: all }) => `${name ? `${name} ` : ''}${formatValue(all[index] ?? 0)}`);
      return `${label}: ${values.join(', ')}`;
    })
    .join(lines.length > 1 ? '; ' : ', ')}`;

function Frame({ props, chart, children }: { props: ChartProps; chart: Chart; children: React.ReactNode }) {
  const colors = useColors();
  if (chart.labels.length === 0) {
    return props.emptyText ? <Text style={[styles.empty, { color: colors.textMuted }]}>{props.emptyText}</Text> : null;
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={spoken(chart, props)}
      onLayout={chart.onLayout}
      style={styles.frame}>
      {children}
      {chart.lines.length > 1 && (
        <View style={styles.legend}>
          {chart.lines.map(({ name, color }) => (
            <View key={name} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: color }]} />
              <Text style={[styles.legendText, { color: colors.textMuted }]}>{name}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function DayLabel({ label, center, spacing, plot }: { label: string; center: number; spacing: number; plot: number }) {
  const colors = useColors();
  const start = Math.min(Math.max(center - DAY_WIDTH / 2, 0), plot - DAY_WIDTH);
  const textAlign = center < DAY_WIDTH / 2 ? 'left' : center > plot - DAY_WIDTH / 2 ? 'right' : 'center';
  return (
    <View style={[styles.day, { left: start - center + spacing / 2 }]}>
      <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 11, textAlign }}>
        {label}
      </Text>
    </View>
  );
}

export function LineChart(props: ChartProps) {
  const chart = useChart(props);
  const { axis, plot } = chart;
  const count = chart.labels.length;
  const spacing = count > 1 ? (plot - EDGE * 2) / (count - 1) : 0;
  const look = ({ color, values, dashed = false, filled = true }: Line) => ({
    data: values.map((value, index) => ({
      value,
      labelComponent: () =>
        axis[index] ? (
          <DayLabel label={axis[index]} center={EDGE + spacing * index} spacing={spacing} plot={plot} />
        ) : null,
    })),
    color,
    dataPointsColor: color,
    startFillColor: color,
    endFillColor: color,
    startOpacity: filled ? 0.18 : 0,
    endOpacity: filled ? 0.04 : 0,
    ...(dashed ? { strokeDashArray: [6, 4] } : {}),
  });
  return (
    <Frame props={props} chart={chart}>
      <GiftedLineChart
        {...chart.shared}
        {...(chart.lines.length > 1 ? { dataSet: chart.lines.map(look) } : chart.lines[0] && look(chart.lines[0]))}
        spacing={spacing}
        hideDataPoints={count > 1}
        animateTogether
        areaChart
        thickness={2}
      />
    </Frame>
  );
}

export function BarChart(props: ChartProps) {
  const colors = useColors();
  const chart = useChart(props);
  const { lines, axis, labels, plot } = chart;
  const grouped = lines.length > 1;
  const { slot, barWidth, groupWidth, between, scrolls } = groupedBars(labels.length, lines.length, plot);
  const shown = scrolls ? labels : axis;
  const bars = labels.flatMap((_, index) =>
    lines.map(({ color, values }, position) => ({
      value: values[index] ?? 0,
      frontColor: color,
      label: position === 0 ? (shown[index] ?? '') : '',
      spacing: position === lines.length - 1 ? between : BAR_GAP,
      ...(grouped && position === 0 ? { labelWidth: scrolls ? groupWidth + between / 2 : groupWidth - BAR_GAP } : {}),
    })),
  );
  return (
    <Frame props={props} chart={chart}>
      <GiftedBarChart
        {...chart.shared}
        {...(scrolls ? { disableScroll: false, scrollToEnd: true, showScrollIndicator: true } : {})}
        data={bars}
        xAxisLabelTextStyle={{
          color: colors.textMuted,
          fontSize: 11,
          width: scrolls ? groupWidth + between / 2 : grouped ? groupWidth : Math.max(slot, 32),
          textAlign: 'center',
        }}
        barWidth={barWidth}
        spacing={between}
        barBorderTopLeftRadius={4}
        barBorderTopRightRadius={4}
      />
    </Frame>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  day: { position: 'absolute', width: DAY_WIDTH },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: 12 },
  empty: { fontSize: 14, paddingVertical: 24, textAlign: 'center' },
});
