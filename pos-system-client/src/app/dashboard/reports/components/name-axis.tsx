'use client';

import * as React from 'react';
import { useIsMobile } from '@/hooks/use-mobile';

const LINE_HEIGHT = 16;
const AXIS_GAP = 8;

interface NameTickProps {
  x?: number | string;
  y?: number | string;
  payload?: { value: string };
  labelWidth: number;
  labelHeight: number;
}

function NameTick({ x, y, payload, labelWidth, labelHeight }: NameTickProps): React.ReactElement {
  return (
    <foreignObject
      x={Number(x) - labelWidth + AXIS_GAP}
      y={Number(y) - labelHeight / 2}
      width={labelWidth - AXIS_GAP}
      height={labelHeight}
    >
      <div className="flex h-full items-center justify-end">
        <span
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
