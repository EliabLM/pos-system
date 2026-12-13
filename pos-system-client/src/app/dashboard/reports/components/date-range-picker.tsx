'use client';

import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { DateRangeFilter } from '@/interfaces/reports';
import {
  daysToRange,
  matchingPresets,
  RANGE_PRESETS,
  rangeDays,
  rangeErrors,
  todayKey,
  type RangeDays,
} from './report-range';

const FIELDS = [
  { field: 'from', label: 'Desde' },
  { field: 'to', label: 'Hasta' },
] as const;

export function DateRangePicker({
  value,
  onChange,
}: {
  value: DateRangeFilter;
  onChange: (range: DateRangeFilter) => void;
}): React.ReactElement {
  const id = useId();
  const today = todayKey();
  const applied = rangeDays(value);
  const [draft, setDraft] = useState<RangeDays>(applied);
  const [synced, setSynced] = useState<RangeDays>(applied);

  if (synced.from !== applied.from || synced.to !== applied.to) {
    setSynced(applied);
    setDraft(applied);
  }

  const errors = rangeErrors(draft, today);
  const marked = matchingPresets(draft, today);

  const choose = (days: RangeDays): void => {
    setDraft(days);
    const problems = rangeErrors(days, today);
    if (!problems.from && !problems.to) onChange(daysToRange(days));
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
        {FIELDS.map(({ field, label }) => (
          <div key={field} className="space-y-1">
            <Label htmlFor={`${id}-${field}`}>{label}</Label>
            <Input
              id={`${id}-${field}`}
              type="date"
              value={draft[field]}
              min={field === 'to' ? draft.from || undefined : undefined}
              max={today}
              aria-invalid={Boolean(errors[field])}
              aria-describedby={errors[field] ? `${id}-${field}-error` : undefined}
              onChange={(event) => choose({ ...draft, [field]: event.target.value })}
            />
            {errors[field] && (
              <p id={`${id}-${field}-error`} role="alert" className="text-sm text-destructive">
                {errors[field]}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {RANGE_PRESETS.map(({ label, days }) => (
          <Button
            key={label}
            type="button"
            variant={marked.includes(label) ? 'default' : 'outline'}
            aria-pressed={marked.includes(label)}
            size="sm"
            onClick={() => choose(days(today))}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
