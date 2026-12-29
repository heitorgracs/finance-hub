import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isInvestmentIncome, type FlowGroup, type FlowGroupId, type FlowKind, type FlowNode, type MoneyFlow } from '../../domain/moneyFlow';
import type { Point } from '../ui/HoverTip';
import { orderKey } from '../../hooks/useTweened';
import { useWindowHeight } from '../../hooks/useWindowHeight';
import { formatBRL } from '../../utils/format';

export const FLOW_COLORS: Record<FlowKind, string> = {
  in: 'var(--semantic-income)',
  out: 'var(--semantic-expense)',
  save: 'var(--semantic-save)',
  invest: 'var(--semantic-invest)',
  other: 'var(--flow-other)',
};

export const GROUP_COLORS: Record<FlowGroupId, string> = {
  'g-INCOME': FLOW_COLORS.in,
  'g-INVEST': FLOW_COLORS.invest,
  'g-RECURRING': FLOW_COLORS.out,
  'g-SPORADIC': 'var(--semantic-expense-light)',
  'g-CASH': FLOW_COLORS.out,
  'g-CREDIT': 'var(--semantic-expense-light)',
};
/** Both views take turns here, so one gives way to the other in the same place. */
const GROUPS: Record<FlowNode['side'], FlowGroupId[]> = {
  from: ['g-INCOME', 'g-INVEST'],
  to: ['g-RECURRING', 'g-CASH', 'g-SPORADIC', 'g-CREDIT'],
};
/** Groups seen together. Each set finds its own place, so one that leaves does not push the one that comes. */
const STACKS: FlowGroupId[][] = [
  ['g-INCOME', 'g-INVEST'],
  ['g-RECURRING', 'g-SPORADIC'],
  ['g-CASH', 'g-CREDIT'],
];
/** Two lines of text above the bar of a group. */
const GROUP_LABEL = 44;
/** Height of everything else on the screen of the month, from the menu to the four facts. */
const AROUND = 497;

/** Space that keeps a pending amount out of the trunk, which only adds what has moved. */
const PENDING_GAP = 7;
/** Space between the last group and what goes past it, straight to the trunk. */
const PASS_GAP = 6;

export const getNodeColor = (node: FlowNode) => FLOW_COLORS[isInvestmentIncome(node) ? 'invest' : node.kind];

/** Name of a node's animated amount. One that changes sides shrinks on one and grows on the other. */
export const flowKey = (node: FlowNode) => `${node.side}|${node.id}`;
/** From 0 to 1 while a node enters, and back while it leaves. */
export const presenceKey = (key: string) => `@${key}`;
/** The part of a node that came on the chosen day. */
export const newsKey = (key: string) => `+${key}`;

/** The part of a node that goes through a group. */
export const linkKey = (nodeKey: string, group: FlowGroupId) => `>${group}|${nodeKey}`;

/** Percent above (or below) the other month, from the amount over what it was there: 1.72 is 72. */
export const getChangePercent = (share: number) => {
  const percent = Math.round((share - 1) * 100);
  // Only what is gone altogether is 100% less
  return percent === -100 && share > 0 ? -99 : percent;
};
const formatChange = (share: number) => {
  const percent = getChangePercent(share);
  return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent).toLocaleString('pt-BR')}%`;
};

export interface FlowFigureProps {
  flow: MoneyFlow;
  /** Animated amounts by `flowKey`, with each node's presence and place in the list. */
  values: ReadonlyMap<string, number>;
  /** What each node gained (or lost) on the chosen day, or against another month, by `flowKey`. */
  news: ReadonlyMap<string, number>;
  /** While comparing: each node (by `flowKey`) and group (by id) over its total in the other month. Shown as a percent, in place of the change. */
  shares: ReadonlyMap<string, number>;
  /** Since when, in words, for who does not see the figure. */
  newsSince: string;
  /** Nodes to keep lit, and the group when it is the one pointed at. Empty means no emphasis. */
  focus: ReadonlySet<string>;
  masked: boolean;
  onPoint: (node: FlowNode, at: Point) => void;
  onLeave: () => void;
  onSelect: (node: FlowNode) => void;
  onPointGroup: (group: FlowGroup, at: Point) => void;
  onSelectGroup: (group: FlowGroup) => void;
}

/** One ribbon of a node: through a group, or straight to the trunk. */
interface Strand {
  group: FlowGroupId | null;
  value: number;
  fresh: number;
}

interface Item {
  node: FlowNode;
  value: number;
  presence: number;
  key: string;
  /** Animated size of what is new, and how visible its amount is. */
  fresh: number;
  freshText: number;
  strands: Strand[];
}

interface PlacedGroup {
  id: FlowGroupId;
  value: number;
  fresh: number;
  presence: number;
  y: number;
  height: number;
  trunkY: number;
  /** Where each node's strand starts inside the bar. */
  offsets: Map<string, number>;
}

interface Placed extends Item {
  /** Bar position, and where its ribbon meets the trunk. */
  y: number;
  height: number;
  trunkY: number;
  middle: number;
  /** What goes straight to the trunk: where it starts in the bar, and its height beside the groups. */
  pass: { at: number; size: number; y: number } | null;
}

/** Both sides of the month: every ribbon enters or leaves the same trunk, so they must add up. */
let ruler: CanvasRenderingContext2D | null = null;
/** The name that fits beside the bar: whole, then short, then cut. The hover always has it whole. */
function fitLabel({ label, shortLabel }: FlowNode, room: number): string {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return label;
  ruler.font = `15px ${getComputedStyle(document.body).fontFamily}`;
  const fits = (text: string) => ruler!.measureText(text).width <= room;
  if (fits(label)) return label;
  if (fits(shortLabel)) return shortLabel;
  let end = shortLabel.length;
  while (end > 1 && !fits(`${shortLabel.slice(0, end).trimEnd()}…`)) end -= 1;
  return `${shortLabel.slice(0, end).trimEnd()}…`;
}

export function FlowFigure({ flow, values, news, shares, newsSince, focus, masked, onPoint, onLeave, onSelect, onPointGroup, onSelectGroup }: FlowFigureProps) {
  const box = useRef<HTMLDivElement>(null);
  const stripes = `stripes${useId().replace(/[^\w-]/g, '')}`;
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A node that left keeps its description while it shrinks.
  const known = useRef(new Map<string, FlowNode>());
  useMemo(() => {
    for (const node of flow.nodes) known.current.set(flowKey(node), node);
  }, [flow.nodes]);
  const knownGroups = useRef(new Map<FlowGroupId, FlowGroup>());
  useMemo(() => {
    for (const group of flow.groups) knownGroups.current.set(group.id, group);
  }, [flow.groups]);
  // The amount of the day before stays while it fades
  const told = useRef(new Map<string, { change: number; share?: number }>());
  useMemo(() => {
    for (const [key, change] of news) told.current.set(key, { change, share: shares.get(key) });
    for (const [key, share] of shares) if (!news.has(key)) told.current.set(key, { change: share - 1, share });
  }, [news, shares]);

  const small = width < 700;
  const windowHeight = useWindowHeight();
  const labelWidth = small ? 120 : Math.min(240, width * 0.2);
  const barWidth = small ? 8 : 12;

  /** 1 when `other` is above, 0 when below, and in between while the two trade places. */
  const above = (item: Item, other: Item) =>
    item.key < other.key ? 1 - (values.get(orderKey(item.key, other.key)) ?? 0) : (values.get(orderKey(other.key, item.key)) ?? 1);

  const nodesOf = (side: 'from' | 'to'): Item[] =>
    [...values]
      .flatMap(([key, value]) => {
        const node = known.current.get(key);
        if (node?.side !== side || value <= 0.005) return [];
        const fresh = newsKey(key);
        const freshValue = values.get(fresh) ?? 0;
        // A narrow window has no room for the groups
        const strands: Strand[] = (small ? [] : GROUPS[side]).flatMap((group) => {
          const link = linkKey(key, group);
          const part = Math.min(value, values.get(link) ?? 0);
          return part > 0.005 ? [{ group, value: part, fresh: values.get(newsKey(link)) ?? 0 }] : [];
        });
        const rest = value - strands.reduce((sum, s) => sum + s.value, 0);
        if (rest > 0.01 || strands.length === 0) {
          strands.push({ group: null, value: rest, fresh: Math.max(0, freshValue - strands.reduce((sum, s) => sum + s.fresh, 0)) });
        }
        return [
          {
            node,
            value,
            presence: values.get(presenceKey(key)) ?? 1,
            key,
            fresh: freshValue,
            freshText: values.get(presenceKey(fresh)) ?? 0,
            strands,
          },
        ];
      })
      .sort((a, b) => above(a, b) - above(b, a) || (a.key < b.key ? -1 : 1));
  const from = nodesOf('from');
  const to = nodesOf('to');
  /** What crosses the trunk; a pending amount has not left yet. */
  const moved = (item: Item) => (item.node.isPending ? 0 : item.value);
  const sum = (list: Item[]) => list.reduce((acc, item) => acc + moved(item), 0);
  const total = Math.max(sum(from), sum(to), 1);
  // A node counts as much as it is present, so nothing jumps when one enters or leaves
  const countOf = (list: Item[]) => list.reduce((acc, item) => acc + item.presence, 0);
  const count = Math.max(countOf(from), countOf(to));
  // Takes what the window has left, between the size at which names still read and the one with room to spare
  const row = small ? 42 : Math.min(43, Math.max(38, (windowHeight - AROUND - 12) / Math.max(1, count)));
  const gap = small ? 6 : 3 + (row - 38) * 0.4;
  const slotMin = row - gap;
  const height = Math.max(small ? 440 : 340, count * row + 12, small ? 0 : Math.min(windowHeight - AROUND, Math.max(400, count * 43 + 72)));

  // The largest scale at which every bar still has room for its label
  const slot = (item: Item, scale: number) => Math.max(item.value * scale, slotMin * item.presence);
  const need = (list: Item[], scale: number) =>
    list.reduce((acc, item) => acc + slot(item, scale) + gap * item.presence, -gap);
  const inGroup = (item: Item, group: FlowGroupId) => item.strands.find((s) => s.group === group)?.value ?? 0;
  const groupsOf = (list: Item[], side: FlowNode['side']) =>
    GROUPS[side]
      .map((id) => ({ id, value: list.reduce((acc, item) => acc + inGroup(item, id), 0), presence: values.get(presenceKey(id)) ?? 0 }))
      .filter((group) => group.value > 0.005);
  const groupNeed = (list: Item[], side: FlowNode['side'], scale: number) =>
    groupsOf(list, side).reduce((acc, group) => acc + group.value * scale + (GROUP_LABEL + 6) * group.presence, PASS_GAP) +
    list.reduce((acc, item) => acc + ((item.strands.find((s) => s.group === null)?.value ?? 0) * scale + 2) * item.presence, 0);
  let scale = 0;
  // The first amount of the month grows too, instead of filling the figure at once
  let high = (height * Math.max(0, ...from.concat(to).map((item) => item.presence))) / total;
  for (let i = 0; i < 28; i += 1) {
    const mid = (scale + high) / 2;
    if (Math.max(need(from, mid), need(to, mid), groupNeed(from, 'from', mid), groupNeed(to, 'to', mid)) > height - 8) high = mid;
    else scale = mid;
  }
  const trunkHeight = total * scale;
  // Moves up only when what hangs from it would not fit below
  const pending = to.reduce((acc, item) => acc + (item.node.isPending ? item.value * scale + (PENDING_GAP + 1) * item.presence : 0), 0);
  const trunkTop = Math.min((height - trunkHeight) / 2, height - trunkHeight - pending);
  const middleX = width / 2;

  const place = (list: Item[]): Placed[] => {
    const top = (height - need(list, scale)) / 2;
    // Groups meet the trunk first, then what goes straight to it
    const straight = (item: Item) => (item.node.isPending ? 0 : (item.strands.find((s) => s.group === null)?.value ?? 0));
    const grouped = list.reduce((acc, item) => acc + moved(item) - straight(item), 0);
    return list.map((item) => {
      let y = top;
      let trunkY = trunkTop + (item.node.isPending ? trunkHeight + PENDING_GAP : grouped * scale);
      for (const other of list) {
        if (other === item) continue;
        const share = above(item, other);
        y += share * (slot(other, scale) + gap * other.presence);
        if (!item.node.isPending) trunkY += share * straight(other) * scale;
      }
      const size = item.value * scale;
      const room = slot(item, scale);
      const barY = y + (room - size) / 2;
      const direct = item.strands.find((s) => s.group === null);
      const at = barY + size - (direct?.value ?? 0) * scale;
      return {
        ...item,
        y: barY,
        height: size,
        trunkY,
        middle: y + room / 2,
        pass: direct ? { at, size: direct.value * scale, y: at } : null,
      };
    });
  };
  /** Room taken, beside the groups, by what passes above this item. */
  const passAbove = (list: Placed[], item: Placed) =>
    list.reduce((acc, other) => (other === item || !other.pass ? acc : acc + above(item, other) * (other.pass.size + 2) * other.presence), 0);

  /** Each group sits between its items and its place in the trunk, with room above for its name. */
  const placeGroups = (list: Placed[], side: FlowNode['side']): PlacedGroup[] => {
    const passing = list.filter((item) => item.pass);
    const bottom = height - 4;
    // Lowest place for the groups that lets everything else go by without a detour, and the lowest one possible
    const floor = Math.min(
      bottom,
      ...passing.map((item) => bottom + (item.pass!.y - PASS_GAP - passAbove(list, item) - bottom) * item.presence)
    );
    const limit = bottom - passing.reduce((acc, item) => acc + (item.pass!.size + 2) * item.presence, passing.length > 0 ? PASS_GAP : 0);
    let trunkY = trunkTop;
    const groups = groupsOf(list, side).map((group): PlacedGroup => {
      const offsets = new Map<string, number>();
      let center = 0;
      for (const item of list) {
        const part = inGroup(item, group.id);
        if (part === 0) continue;
        const before = item.strands.slice(0, item.strands.findIndex((s) => s.group === group.id)).reduce((acc, s) => acc + s.value, 0);
        center += (part / group.value) * (item.y + (before + part / 2) * scale);
        offsets.set(
          flowKey(item.node),
          list.reduce((acc, other) => (other === item ? acc : acc + above(item, other) * inGroup(other, group.id) * scale), 0)
        );
      }
      const size = group.value * scale;
      const y = (center + trunkY + size / 2) / 2 - size / 2;
      const placed = { ...group, y, height: size, trunkY, offsets, fresh: list.reduce((acc, item) => acc + (item.strands.find((s) => s.group === group.id)?.fresh ?? 0), 0) };
      trunkY += size;
      return placed;
    });
    for (const ids of STACKS) {
      const stack = groups.filter((group) => ids.includes(group.id));
      const lift = (lowest: number) => {
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          const [group, under] = [stack[i], stack[i + 1]];
          group.y = Math.min(group.y, lowest - group.height);
          if (under) group.y -= Math.max(0, group.y + group.height + (GROUP_LABEL + 6) * under.presence - under.y) * under.presence;
        }
      };
      const drop = () => {
        // A neighbour pushes only as much as it is present, so nothing jumps when it is gone
        stack.forEach((group, i) => {
          group.y = Math.max(group.y, GROUP_LABEL * group.presence);
          const over = stack[i - 1];
          if (over) group.y += Math.max(0, over.y + over.height + (GROUP_LABEL + 6) * group.presence - group.y) * over.presence;
        });
      };
      drop();
      lift(floor);
      drop();
      lift(limit);
    }
    // What goes straight to the trunk keeps below the groups all the way
    for (const item of passing) {
      const pass = item.pass!;
      const clear = PASS_GAP + passAbove(list, item);
      pass.y += Math.max(0, ...groups.map((group) => (group.y + group.height + clear - pass.at) * group.presence));
    }
    return groups;
  };

  const ribbon = (x1: number, a: number, x2: number, b: number, size: number) => {
    const cx = (x1 + x2) / 2;
    return `M${x1} ${a}C${cx} ${a} ${cx} ${b} ${x2} ${b}V${b + size}C${cx} ${b + size} ${cx} ${a + size} ${x1} ${a + size}Z`;
  };
  /** Straight between an item and the trunk, in two bends: every ribbon bends in the same places, so order is enough to keep them apart. */
  const passRibbon = (isFrom: boolean, itemX: number, at: number, y: number, trunkY: number, size: number) => {
    const near = groupX(isFrom);
    const [x1, a, x2, b] = isFrom ? [itemX, at, middleX - barWidth / 2, trunkY] : [middleX + barWidth / 2, trunkY, itemX, at];
    const far = near + barWidth;
    const c1 = (x1 + near) / 2;
    const c2 = (far + x2) / 2;
    return (
      `M${x1} ${a}C${c1} ${a} ${c1} ${y} ${near} ${y}H${far}C${c2} ${y} ${c2} ${b} ${x2} ${b}V${b + size}` +
      `C${c2} ${b + size} ${c2} ${y + size} ${far} ${y + size}H${near}C${c1} ${y + size} ${c1} ${a + size} ${x1} ${a + size}Z`
    );
  };
  /** Set only while a group is pointed at: then just its own strands stay lit. */
  const pointedGroup = [...GROUPS.from, ...GROUPS.to].find((id) => focus.has(id));
  const strandOpacity = (item: Item, group: FlowGroupId | null) =>
    !focus.has(item.node.id) ? 0.22 : pointedGroup && pointedGroup !== group ? 0.08 : 0.44;
  const groupX = (isFrom: boolean) => {
    const edge = labelWidth + barWidth;
    return (isFrom ? (edge + middleX) / 2 : (middleX + width - edge) / 2) - barWidth / 2;
  };

  const renderSide = (list: Placed[], groups: PlacedGroup[], isFrom: boolean) =>
    list.map((item) => {
      const { node, value, presence, y, height: size, trunkY, middle, pass, strands, freshText } = item;
      const x = isFrom ? labelWidth : width - labelWidth - barWidth;
      const h = Math.max(1.5 * presence, size);
      // One name fades out before another shows up in the same place
      const textOpacity = Math.max(0, (presence - 0.6) / 0.4);
      const isOn = focus.has(node.id);
      const color = getNodeColor(node);
      let used = 0;
      const pieces = strands.map(({ group, value: part, fresh }) => {
        const at = y + used;
        const target = group && groups.find((g) => g.id === group);
        // Thin ones fade with their group instead of vanishing at once
        const thick = Math.max(1.5 * presence * (target ? target.presence : 1), part * scale);
        used += part * scale;
        const end = target ? target.y + (target.offsets.get(flowKey(node)) ?? 0) : trunkY;
        const endX = target ? groupX(isFrom) : middleX - barWidth / 2;
        const slice = part > 0 ? Math.min(1, fresh / part) * thick : 0;
        const path = (from: number) =>
          !target
            ? passRibbon(isFrom, isFrom ? x + barWidth : x, at + from, (pass?.y ?? at) + from, end + from, thick - from)
            : isFrom
            ? ribbon(x + barWidth, at + from, endX, end + from, thick - from)
            : ribbon(endX + barWidth, end + from, x, at + from, thick - from);
        return { group, at, thick, slice, path, color: group ? GROUP_COLORS[group] : color };
      });
      const textX = isFrom ? labelWidth - (small ? 8 : 14) : width - labelWidth + (small ? 8 : 14);
      const anchor = isFrom ? 'end' : 'start';
      const amount = formatBRL(value, { masked });
      const { change, share } = told.current.get(flowKey(node)) ?? { change: 0 };
      const changeText = share !== undefined ? formatChange(share) : `${change < 0 ? '−' : '+'}${formatBRL(Math.abs(change), { masked })}`;
      const isNews = news.has(flowKey(node));
      const changeLabel = !small && freshText > 0 && (
        <tspan
          data-testid={isNews ? `flow-news-${node.id}` : undefined}
          fontSize={12}
          fontWeight={500}
          opacity={freshText}
          style={{ fill: change <= 0 ? 'var(--text-tertiary)' : color }}
        >
          {isFrom ? `${changeText}\u2002` : `\u2002${changeText}`}
        </tspan>
      );
      return (
        <g
          key={flowKey(node)}
          role="button"
          tabIndex={0}
          data-testid={`flow-${node.id}`}
          data-ref={isFrom ? 'INI-03.a' : 'INI-03.b'}
          aria-label={`${node.label}: ${amount}${node.estimated ? ', estimado' : ''}${node.isPending ? ', ainda não pago' : ''}${isNews ? `, ${changeText} ${newsSince}` : ''}`}
          style={{ opacity: focus.size > 0 && !isOn ? 0.18 : 1, transition: 'opacity 260ms' }}
          className="cursor-pointer outline-none [&:focus-visible>.bar]:stroke-[var(--text-primary)] [&:focus-visible>.bar]:stroke-2"
          onPointerMove={(e) => onPoint(node, { x: e.clientX, y: e.clientY })}
          onPointerLeave={onLeave}
          onFocus={(e) => {
            if (!e.currentTarget.matches(':focus-visible')) return;
            const r = e.currentTarget.getBoundingClientRect();
            onPoint(node, { x: r.left + r.width / 2, y: r.top + r.height / 2, anchor: e.currentTarget });
          }}
          onBlur={onLeave}
          onClick={() => onSelect(node)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            onSelect(node);
          }}
        >
          {node.isPending && (
            <g
              data-testid="flow-pending"
              opacity={focus.size > 0 ? 1 : 0.7 + (isNews && change > 0 ? 0.3 * freshText : 0)}
              style={{ transition: 'opacity 260ms' }}
            >
              {[
                { paint: color, opacity: 0.1 },
                { paint: `url(#${stripes})`, opacity: 1 },
              ].map(({ paint, opacity }) => (
                <path
                  key={paint}
                  data-band={opacity === 1 ? node.id : undefined}
                  d={passRibbon(false, x, y, pass?.y ?? y, trunkY, h)}
                  fill={paint}
                  fillOpacity={opacity}
                />
              ))}
              <rect
                x={middleX - barWidth / 2}
                y={trunkY}
                width={barWidth}
                height={h}
                rx={2}
                fill={`url(#${stripes}-trunk)`}
              />
            </g>
          )}
          {!node.isPending &&
            pieces.map((piece) => (
              <React.Fragment key={piece.group ?? 'trunk'}>
                <path
                  data-band={piece.group ? `${piece.group}>${node.id}` : node.id}
                  d={piece.path(0)}
                  fill={piece.color}
                  fillOpacity={strandOpacity(item, piece.group)}
                  style={{ transition: 'fill-opacity 260ms' }}
                />
                {piece.slice > 0.05 && <path d={piece.path(piece.thick - piece.slice)} fill={piece.color} fillOpacity={0.55} />}
              </React.Fragment>
            ))}
          {node.isPending ? (
            <rect
              className="bar"
              x={x + 0.75}
              y={y + 0.75}
              width={barWidth - 1.5}
              height={Math.max(1, h - 1.5)}
              rx={2}
              fill={`url(#${stripes})`}
              stroke={color}
              strokeWidth={1.5}
            />
          ) : (
            <>
              <rect className="bar" x={x} y={y} width={barWidth} height={h} rx={2} fill={pieces[0].color} />
              {pieces.slice(1).map((piece) => (
                <rect key={piece.group ?? 'trunk'} x={x} y={piece.at} width={barWidth} height={piece.thick} rx={2} fill={piece.color} />
              ))}
            </>
          )}
          <text x={textX} y={middle - 3} textAnchor={anchor} opacity={textOpacity} className="fill-[var(--text-secondary)]">
            {small ? node.shortLabel : fitLabel(node, labelWidth - 14)}
          </text>
          <text
            x={textX}
            y={middle + 14}
            textAnchor={anchor}
            opacity={textOpacity}
            className="fill-[var(--text-primary)] font-semibold"
          >
            {isFrom && changeLabel}
            {amount}
            {node.estimated ? ' est.' : ''}
            {!isFrom && changeLabel}
          </text>
          <rect
            x={isFrom ? 0 : width - labelWidth - barWidth}
            y={Math.min(y, middle - slotMin / 2)}
            width={labelWidth + barWidth}
            height={Math.max(h, slotMin)}
            fill="transparent"
          />
        </g>
      );
    });

  const renderGroups = (groups: PlacedGroup[], list: Placed[], isFrom: boolean) =>
    groups.map(({ id, value, fresh, presence, y, height: size, trunkY, offsets }) => {
      const group = knownGroups.current.get(id);
      if (!group) return null;
      const x = groupX(isFrom);
      const h = Math.max(1.5 * presence, size);
      const color = GROUP_COLORS[id];
      const lit = list.filter((item) => focus.has(item.node.id) && inGroup(item, id) > 0);
      const isOn = pointedGroup ? pointedGroup === id : lit.length > 0;
      const isWhole = focus.size === 0 || pointedGroup === id;
      const path = (from: number, thick: number) =>
        isFrom
          ? ribbon(x + barWidth, y + from, middleX - barWidth / 2, trunkY + from, thick)
          : ribbon(middleX + barWidth / 2, trunkY + from, x, y + from, thick);
      const slice = Math.min(1, fresh / value) * h;
      const compared = told.current.get(id)?.share;
      const comparedOpacity = values.get(presenceKey(newsKey(id))) ?? 0;
      const amount = formatBRL(value, { masked });
      const textOpacity = Math.max(0, (presence - 0.6) / 0.4);
      return (
        <g
          key={id}
          role="button"
          tabIndex={0}
          data-testid={`flow-${id}`}
          data-ref={isFrom ? 'INI-03.d' : 'INI-03.e'}
          aria-label={`${group.label}: ${amount}${shares.has(id) ? `, ${formatChange(shares.get(id)!)} ${newsSince}` : ''}`}
          style={{ opacity: focus.size > 0 && !isOn ? 0.18 : 1, transition: 'opacity 260ms' }}
          className="cursor-pointer outline-none [&:focus-visible>.bar]:stroke-[var(--text-primary)] [&:focus-visible>.bar]:stroke-2"
          onPointerMove={(e) => onPointGroup(group, { x: e.clientX, y: e.clientY })}
          onPointerLeave={onLeave}
          onFocus={(e) => {
            if (!e.currentTarget.matches(':focus-visible')) return;
            const r = e.currentTarget.getBoundingClientRect();
            onPointGroup(group, { x: r.left + r.width / 2, y: r.top + r.height / 2, anchor: e.currentTarget });
          }}
          onBlur={onLeave}
          onClick={() => onSelectGroup(group)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            onSelectGroup(group);
          }}
        >
          <path
            data-band={id}
            d={path(0, h)}
            fill={color}
            fillOpacity={focus.size === 0 ? 0.22 : isWhole ? 0.44 : 0.08}
            style={{ transition: 'fill-opacity 260ms' }}
          />
          {!pointedGroup &&
            lit.map((item) => (
              <path
                key={flowKey(item.node)}
                d={path(offsets.get(flowKey(item.node)) ?? 0, Math.max(1.5, inGroup(item, id) * scale))}
                fill={color}
                fillOpacity={0.4}
              />
            ))}
          {slice > 0.05 && <path d={path(h - slice, slice)} fill={color} fillOpacity={0.55} />}
          <rect className="bar" x={x} y={y} width={barWidth} height={h} rx={2} fill={color} />
          <rect x={x - 50} y={y - GROUP_LABEL + 4} width={100 + barWidth} height={GROUP_LABEL - 4} fill="transparent" />
          <g
            textAnchor="middle"
            opacity={textOpacity}
            className="fill-[var(--text-primary)] stroke-[var(--bg-canvas)]"
            strokeWidth={4}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            <text x={x + barWidth / 2} y={y - 26}>{group.label}</text>
            <text x={x + barWidth / 2} y={y - 9} className="font-semibold">
              {amount}
              {compared !== undefined && comparedOpacity > 0 && (
                <tspan
                  data-testid={shares.has(id) ? `flow-news-${id}` : undefined}
                  fontSize={12}
                  fontWeight={500}
                  opacity={comparedOpacity}
                  style={{ fill: compared <= 1 ? 'var(--text-tertiary)' : color }}
                >
                  {`\u2002${formatChange(compared)}`}
                </tspan>
              )}
            </text>
          </g>
        </g>
      );
    });

  const placedFrom = place(from);
  const placedTo = place(to);
  const groupsFrom = placeGroups(placedFrom, 'from');
  const groupsTo = placeGroups(placedTo, 'to');

  return (
    <div ref={box} data-ref="INI-03" className="w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label="De onde veio e para onde foi o dinheiro do mês"
          data-testid="flow-figure"
          className="block tabular-nums"
          fontSize={small ? 13 : 15}
        >
          <defs>
            {[
              ['', FLOW_COLORS.out],
              ['-trunk', 'var(--text-primary)'],
            ].map(([suffix, color]) => (
              <pattern key={suffix} id={stripes + suffix} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={3} height={7} fill={color} />
              </pattern>
            ))}
          </defs>
          {renderSide(placedFrom, groupsFrom, true)}
          {renderSide(placedTo, groupsTo, false)}
          {renderGroups(groupsFrom, placedFrom, true)}
          {renderGroups(groupsTo, placedTo, false)}
          {(from.length > 0 || to.length > 0) && (
            <rect
              data-ref="INI-03.c"
              x={middleX - barWidth / 2}
              y={trunkTop}
              width={barWidth}
              height={Math.max(2, trunkHeight)}
              rx={3}
              className="fill-[var(--text-primary)]"
            />
          )}
        </svg>
      )}
    </div>
  );
}
