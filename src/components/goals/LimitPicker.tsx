import React from 'react';
import { useFinance } from '../../store/FinanceContext';
import { AmountPicker, onlyOnce, QuickPicks } from '../ui/AmountPicker';

const CUTS = [
  { part: 0.9, label: '10% a menos' },
  { part: 0.75, label: '25% a menos' },
  { part: 0.5, label: 'metade' },
];

/** What an expense may take each month, beside what it takes today. Fills two columns of its row. */
export function LimitPicker({ label, value, average, onChange }: { label: string; value: number; average: number; onChange: (value: number) => void }) {
  const { privacyMode: masked } = useFinance();
  return (
    <>
      <AmountPicker label={label} value={value} step={10} masked={masked} onChange={onChange} />
      <QuickPicks
        label={`${label}, valores prontos`}
        className="justify-end"
        value={value}
        onChange={onChange}
        picks={onlyOnce([{ value: average, label: 'média' }, ...CUTS.map((c) => ({ value: Math.round((average * c.part) / 10) * 10, label: c.label }))])}
      />
    </>
  );
}
