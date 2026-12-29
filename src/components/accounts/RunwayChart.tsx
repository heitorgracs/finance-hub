import React from 'react';
import type { Runway } from '../../domain/ahead';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

const W = 1296;
const H = 170;
const TOP = 44;
const BASE = TOP + H;
const END = W - 170;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const cut = (text: string) => (text.length > 20 ? `${text.slice(0, 19).trim()}…` : text);

/** The balance going down day by day until the income: what is left at the end is the free part. */
export function RunwayChart({ runway, today }: { runway: Runway; today: string }) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const { start, free, income } = runway;
  const span = Math.max(1, daysBetween(today, income.date));
  const x = (date: string) => (daysBetween(today, date) / span) * END;

  const days = [...new Set(runway.events.map((e) => e.date))].map((date) => {
    const list = runway.events.filter((e) => e.date === date);
    return { date, list, amount: list.reduce((sum, e) => sum + e.amount, 0) };
  });
  const low = Math.min(0, free);
  const top = Math.max(start, free + income.amount, 1);
  // The income is usually much larger than the rest: past the frame it is only an arrow up
  const limit = Math.max(start * 1.25, 1);
  const ceiling = Math.min(top, limit);
  const y = (v: number) => BASE - ((Math.min(v, ceiling) - low) / (ceiling - low)) * H;

  let level = start;
  const steps = days.map((d) => {
    const from = level;
    level += d.amount;
    return { ...d, from, to: level, at: x(d.date) };
  });
  const line = [`0,${y(start)}`, ...steps.flatMap((s) => [`${s.at},${y(s.from)}`, `${s.at},${y(s.to)}`]), `${END},${y(level)}`];
  // Only the ones with room for a name
  const named: typeof steps = [];
  for (const s of [...steps].sort((a, b) => a.amount - b.amount)) if (named.length < 4 && named.every((n) => Math.abs(n.at - s.at) > 190)) named.push(s);

  return (
    <svg viewBox={`0 0 ${W} ${BASE + 40}`} className="w-full" role="img" data-ref="CON-12" data-testid="runway" aria-label={`Hoje, ${money(start)}. Até ${formatDateBR(income.date)}, ${free >= 0 ? 'sobram' : 'faltam'} ${money(Math.abs(free))}.`}>
      <polygon points={`0,${y(low)} ${line.join(' ')} ${END},${y(low)}`} fill="var(--bg-elevated)" />
      {free > 0 && <rect x="0" y={y(free)} width={END} height={y(0) - y(free)} fill="var(--text-tertiary)" opacity="0.45" />}
      {low < 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--text-tertiary)" strokeDasharray="2 6" />}
      <line x1="0" x2={W} y1={BASE} y2={BASE} stroke="var(--border-strong)" />
      <polyline points={line.join(' ')} fill="none" stroke="var(--text-primary)" strokeWidth="2.5" />
      {steps.map((s) => (
        <g
          key={s.date}
          tabIndex={0}
          className="outline-none focus-visible:[&>rect]:stroke-[var(--text-primary)]"
          {...bind(<TipContent masked={masked} title={formatDateBR(s.date)} amount={-s.amount} rows={s.list.length > 1 ? s.list.map((e) => ({ label: e.name, amount: e.amount })) : []} facts={s.list.length === 1 ? [s.list[0].name] : []} note={`Ficam ${money(s.to)}.`} />)}
        >
          <rect x={s.at - 12} y={y(s.from) - 6} width="24" height={y(s.to) - y(s.from) + 12} fill="transparent" />
          <line x1={s.at} x2={s.at} y1={y(s.from)} y2={y(s.to)} stroke={s.list.some((e) => e.kind === 'INVOICE') ? 'var(--semantic-expense)' : 'var(--text-secondary)'} strokeWidth="6" />
        </g>
      ))}
      {named.map((s) => {
        const isLeft = s.at > 200;
        return (
          <g key={`n${s.date}`} textAnchor={isLeft ? 'end' : 'start'} className="pointer-events-none">
            <text x={s.at + (isLeft ? -12 : 12)} y={y(s.from) - 30} fontSize="15" fontWeight="600" fill="var(--text-primary)">{s.list.length === 1 ? cut(s.list[0].name) : `${s.list.length} contas`}</text>
            <text x={s.at + (isLeft ? -12 : 12)} y={y(s.from) - 12} fontSize="13" fill="var(--text-secondary)">{money(-s.amount)}, dia {Number(s.date.slice(8, 10))}</text>
          </g>
        );
      })}
      <g {...bind(<TipContent masked={masked} title={income.name} amount={income.amount} facts={[`previsto para ${formatDateBR(income.date)}`]} />)}>
        <line x1={END} x2={END} y1={y(free)} y2={y(free + income.amount)} stroke="var(--semantic-income)" strokeWidth="6" strokeDasharray="8 4" />
        <text x={END + 14} y={y(free + income.amount) + 6} fontSize="15" fontWeight="600" fill="var(--text-primary)">{cut(income.name)}</text>
        <text x={END + 14} y={y(free + income.amount) + 26} fontSize="13" fill="var(--text-secondary)">+{money(income.amount)}</text>
      </g>
      <text x="0" y={y(start) - 12} fontSize="15" fontWeight="600" fill="var(--text-primary)">hoje, {money(start)}</text>
      {free > 0 && y(0) - y(free) > 30 && <text x="16" y={y(0) - 14} fontSize="16" fontWeight="600" fill="var(--text-primary)">livre, {money(free)}</text>}
      <text x="0" y={BASE + 26} fontSize="13" fill="var(--text-secondary)">{formatDateBR(today)}</text>
      <text x={END} y={BASE + 26} textAnchor="middle" fontSize="13" fill="var(--text-secondary)">{formatDateBR(income.date)}</text>
    </svg>
  );
}
