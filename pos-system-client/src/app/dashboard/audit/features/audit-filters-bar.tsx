'use client';

import { useId } from 'react';
import { IconFilterOff } from '@tabler/icons-react';
import { AUDIT_THEMES } from '@pos/core/audit';
import { THEME_LABELS } from '@pos/core/audit-queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUsers } from '@/hooks/useUsers';
import { matchingPresets, RANGE_PRESETS } from '../../reports/components/report-range';
import { ASSISTANT, type AuditScreenFilters } from './audit-filters';

const ALL = 'all';

export default function AuditFiltersBar({
  filters,
  active,
  today,
  onChange,
  onClear,
}: {
  filters: AuditScreenFilters;
  active: boolean;
  today: string;
  onChange: (filters: AuditScreenFilters) => void;
  onClear: () => void;
}) {
  const id = useId();
  const { data: people } = useUsers(undefined, true);
  const from = filters.from ?? '';
  const to = filters.to ?? '';
  const reversed = !!from && !!to && to < from;
  const marked = filters.from && filters.to ? matchingPresets({ from: filters.from, to: filters.to }, today) : [];

  const setDay = (field: 'from' | 'to', value: string) => {
    const next: AuditScreenFilters = { ...filters };
    if (value && value <= today) next[field] = value;
    else delete next[field];
    if (next.from && next.to && next.to < next.from) return;
    onChange(next);
  };

  return (
    <div className='space-y-4 rounded-md border p-4' data-testid='audit-filters'>
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='min-w-0 space-y-1'>
          <Label htmlFor={`${id}-theme`}>Sobre qué</Label>
          <Select
            value={filters.theme ?? ALL}
            onValueChange={(value) => {
              const next: AuditScreenFilters = { ...filters };
              const theme = AUDIT_THEMES.find((candidate) => candidate === value);
              if (theme) next.theme = theme;
              else delete next.theme;
              onChange(next);
            }}
          >
            <SelectTrigger id={`${id}-theme`} className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todo</SelectItem>
              {AUDIT_THEMES.map((theme) => (
                <SelectItem key={theme} value={theme}>
                  {THEME_LABELS[theme]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className='min-w-0 space-y-1'>
          <Label htmlFor={`${id}-who`}>Quién</Label>
          <Select
            value={filters.who ?? ALL}
            onValueChange={(value) => {
              const next: AuditScreenFilters = { ...filters };
              if (value === ALL) delete next.who;
              else next.who = value;
              onChange(next);
            }}
          >
            <SelectTrigger id={`${id}-who`} className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos</SelectItem>
              <SelectItem value={ASSISTANT}>El asistente</SelectItem>
              {people?.map((person) => (
                <SelectItem key={person.id} value={person.id}>
                  {person.isDeleted ? `${person.name} (dado de baja)` : person.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className='space-y-2'>
        <p className='text-sm font-medium'>Fechas</p>
        <div className='grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2'>
          {(
            [
              ['from', 'Desde', from],
              ['to', 'Hasta', to],
            ] as const
          ).map(([field, label, value]) => (
            <div key={field} className='min-w-0 space-y-1'>
              <Label htmlFor={`${id}-${field}`}>{label}</Label>
              <Input
                id={`${id}-${field}`}
                type='date'
                value={value}
                max={today}
                min={field === 'to' ? from || undefined : undefined}
                aria-invalid={field === 'to' && reversed}
                onChange={(event) => setDay(field, event.target.value)}
              />
            </div>
          ))}
        </div>
        <div className='flex flex-wrap gap-2'>
          {RANGE_PRESETS.map(({ label, days }) => (
            <Button
              key={label}
              type='button'
              size='sm'
              variant={marked.includes(label) ? 'default' : 'outline'}
              aria-pressed={marked.includes(label)}
              onClick={() => onChange({ ...filters, ...days(today) })}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {active && (
        <Button type='button' variant='outline' size='sm' onClick={onClear}>
          <IconFilterOff className='mr-2 h-4 w-4' />
          Quitar filtros
        </Button>
      )}
    </div>
  );
}
