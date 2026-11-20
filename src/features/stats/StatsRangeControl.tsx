import { useState } from 'react';
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@darkmagicstudios/design-system';
import { STATS_RANGE_PRESETS, type StatsRangePreset } from '@darkmagicstudios/core';
import { useStats } from './store';
import { dateRangeQuery } from './dates';

export function StatsRangeControl() {
  const year = new Date().getUTCFullYear();
  const preset = useStats((state) => state.preset);
  const dateRange = useStats((state) => state.dateRange);
  const [selection, setSelection] = useState<string>(dateRange ? 'custom' : preset);
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const query = dateRangeQuery(from, to);
  const custom = selection === 'custom';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={selection} onValueChange={(value) => {
        setSelection(value);
        if (value === 'custom') return;
        if (value.startsWith('year:')) {
          const selectedYear = value.slice(5);
          useStats.getState().setDateRange(dateRangeQuery(`${selectedYear}-01-01`, `${selectedYear}-12-31`));
        } else useStats.getState().setPreset(value as StatsRangePreset);
      }}>
        <SelectTrigger className="h-8 w-40 text-xs" aria-label="Stats date range"><SelectValue /></SelectTrigger>
        <SelectContent>
          {STATS_RANGE_PRESETS.map((option) => <SelectItem key={option.id} value={option.id} className="text-xs">{option.label}</SelectItem>)}
          {[year, year - 1, year - 2].map((value) => <SelectItem key={value} value={`year:${value}`} className="text-xs">{value} Wrapped</SelectItem>)}
          <SelectItem value="custom" className="text-xs">Custom dates…</SelectItem>
        </SelectContent>
      </Select>
      {custom && <>
        <Input type="date" aria-label="Start date (UTC)" className="h-8 w-36 text-xs" value={from} onChange={(event) => setFrom(event.target.value)} />
        <span className="text-xs text-muted">to</span>
        <Input type="date" aria-label="End date (UTC)" className="h-8 w-36 text-xs" value={to} onChange={(event) => setTo(event.target.value)} />
        <Button variant="outline" size="sm" disabled={!query} onClick={() => query && useStats.getState().setDateRange(query)}>Apply</Button>
        {!query && <span role="alert" className="text-xs text-danger">Choose a valid start and end date.</span>}
      </>}
    </div>
  );
}
