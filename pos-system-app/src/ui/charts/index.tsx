import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { BarChart as GiftedBarChart, LineChart as GiftedLineChart } from 'react-native-gifted-charts';

import { useColors } from '@/ui/theme';
import { niceScale, shortMoney } from './scale';

export interface ChartPoint {
  label: string;
  value: number;
}

interface ChartProps {
  points: ChartPoint[];
  formatValue: (value: number) => string;
  accessibilityLabel: string;
  emptyText?: string;
  height?: number;
}

const SECTIONS = 3;
const AXIS_WIDTH = 52;
const FALLBACK_WIDTH = 300;

function useGeometry(points: ChartPoint[]) {
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const { max, step } = niceScale(Math.max(0, ...points.map((point) => point.value)), SECTIONS);
  return {
    max,
    labels: Array.from({ length: SECTIONS + 1 }, (_, index) => shortMoney(step * index)),
    plot: Math.max(120, width - AXIS_WIDTH - 8),
    onLayout: (event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width)),
  };
}

const MAX_AXIS_LABELS = 5;

function axisLabels(points: ChartPoint[]) {
  const every = Math.max(1, Math.ceil(points.length / MAX_AXIS_LABELS));
  return points.map((point, index) => ({ value: point.value, label: index % every === 0 ? point.label : '' }));
}

const spoken = ({ points, formatValue, accessibilityLabel }: ChartProps) =>
  `${accessibilityLabel}. ${points.map((point) => `${point.label}: ${formatValue(point.value)}`).join(', ')}`;

function Frame({ props, children, onLayout }: { props: ChartProps; children: React.ReactNode; onLayout: (event: LayoutChangeEvent) => void }) {
  const colors = useColors();
  if (props.points.length === 0) {
    return props.emptyText ? <Text style={[styles.empty, { color: colors.textMuted }]}>{props.emptyText}</Text> : null;
  }
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={spoken(props)} onLayout={onLayout} style={styles.frame}>
      {children}
    </View>
  );
}

export function LineChart(props: ChartProps) {
  const colors = useColors();
  const { max, labels, plot, onLayout } = useGeometry(props.points);
  const count = props.points.length;
  return (
    <Frame props={props} onLayout={onLayout}>
      <GiftedLineChart
        data={axisLabels(props.points)}
        height={props.height ?? 140}
        width={plot}
        maxValue={max}
        noOfSections={SECTIONS}
        yAxisLabelTexts={labels}
        yAxisLabelWidth={AXIS_WIDTH}
        yAxisTextStyle={{ color: colors.textMuted, fontSize: 11 }}
        xAxisLabelTextStyle={{ color: colors.textMuted, fontSize: 11, width: 56, textAlign: 'center' }}
        yAxisThickness={0}
        xAxisColor={colors.border}
        rulesColor={colors.border}
        initialSpacing={8}
        endSpacing={8}
        spacing={count > 1 ? (plot - 16) / (count - 1) : 0}
        disableScroll
        hideDataPoints
        animateTogether
        animationDuration={0}
        areaChart
        color={colors.primary}
        thickness={2}
        startFillColor={colors.primary}
        endFillColor={colors.primary}
        startOpacity={0.18}
        endOpacity={0.04}
      />
    </Frame>
  );
}

export function BarChart(props: ChartProps) {
  const colors = useColors();
  const { max, labels, plot, onLayout } = useGeometry(props.points);
  const count = props.points.length;
  const slot = (plot - 16) / count;
  return (
    <Frame props={props} onLayout={onLayout}>
      <GiftedBarChart
        data={axisLabels(props.points)}
        height={props.height ?? 140}
        width={plot}
        maxValue={max}
        noOfSections={SECTIONS}
        yAxisLabelTexts={labels}
        yAxisLabelWidth={AXIS_WIDTH}
        yAxisTextStyle={{ color: colors.textMuted, fontSize: 11 }}
        xAxisLabelTextStyle={{ color: colors.textMuted, fontSize: 11, width: Math.max(slot, 32), textAlign: 'center' }}
        yAxisThickness={0}
        xAxisColor={colors.border}
        rulesColor={colors.border}
        initialSpacing={8}
        endSpacing={8}
        barWidth={Math.max(8, Math.min(28, slot * 0.6))}
        spacing={Math.max(4, slot * 0.4)}
        barBorderTopLeftRadius={4}
        barBorderTopRightRadius={4}
        frontColor={colors.primary}
        disableScroll
        animationDuration={0}
      />
    </Frame>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  empty: { fontSize: 14, paddingVertical: 24, textAlign: 'center' },
});
