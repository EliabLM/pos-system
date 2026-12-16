'use client';

import * as React from 'react';
import { Tooltip, useChartWidth, usePlotArea } from 'recharts';
import { useIsMobile } from '@/hooks/use-mobile';

const LINE_HEIGHT = 16;
const AXIS_GAP = 8;
const TOOLTIP_MAX_WIDTH = 240;

export function NameTooltip(props: React.ComponentProps<typeof Tooltip>): React.ReactElement {
  const plotArea = usePlotArea();
  const chartWidth = useChartWidth() ?? 0;
  const fitsInPlot = !plotArea || plotArea.width >= TOOLTIP_MAX_WIDTH;
  return (
    <Tooltip
      {...props}
      position={fitsInPlot ? undefined : { x: Math.max(0, chartWidth - TOOLTIP_MAX_WIDTH) }}
    />
  );
}

interface NameTickProps {
  x?: number | string;
  y?: number | string;
  payload?: { value: string };
  labelWidth: number;
  labelHeight: number;
}

function useRoomForEllipsis(name: string | undefined, width: number, height: number) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const fit = (): void => {
      const label = ref.current;
      if (!label) return;
      label.style.paddingRight = '';
      if (label.scrollHeight > label.clientHeight) label.style.paddingRight = '1em';
    };
    fit();
    document.fonts.addEventListener('loadingdone', fit);
    return () => document.fonts.removeEventListener('loadingdone', fit);
  }, [name, width, height]);
  return ref;
}

function NameTick({ x, y, payload, labelWidth, labelHeight }: NameTickProps): React.ReactElement {
  const ref = useRoomForEllipsis(payload?.value, labelWidth, labelHeight);
  return (
    <foreignObject
      x={Number(x) - labelWidth + AXIS_GAP}
      y={Number(y) - labelHeight / 2}
      width={labelWidth - AXIS_GAP}
      height={labelHeight}
    >
      <div className="flex h-full items-center justify-end">
        <span
          ref={ref}
          className="line-clamp-1 text-right text-xs text-muted-foreground [overflow-wrap:anywhere]"
          style={{ lineHeight: `${LINE_HEIGHT}px`, WebkitLineClamp: labelHeight / LINE_HEIGHT }}
        >
          {payload?.value}
        </span>
      </div>
    </foreignObject>
  );
}

export function useNameAxis(rows: number) {
  const isMobile = useIsMobile();
  const width = isMobile ? 130 : 220;
  const rowHeight = isMobile ? 6 * LINE_HEIGHT : 4 * LINE_HEIGHT;
  return {
    chartHeight: Math.max(400, rows * rowHeight + 80),
    axisProps: {
      type: 'category' as const,
      width,
      interval: 0,
      tick: <NameTick labelWidth={width} labelHeight={rowHeight} />,
    },
  };
}
