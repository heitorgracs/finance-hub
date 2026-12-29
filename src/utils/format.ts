import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const MASKED_CURRENCY = 'R$ ****';
export const MASKED_PERCENT = '••%';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export interface FormatBRLOptions {
  masked?: boolean;
  compact?: boolean;
  showSign?: boolean;
  decimals?: number;
}

/** Zero for any value that would be written as zero, so it never gets a sign ("-0,0%"). */
function dropNegativeZero(value: number, decimals: number): number {
  return Number(Math.abs(value).toFixed(decimals)) === 0 ? 0 : value;
}

/** The user's choice for totals, kept by the store. An amount that asks for its decimals is not touched. */
let isRounded = false;
export const setRounded = (on: boolean) => {
  isRounded = on;
};

/**
 * Formats a numeric value in Brazilian Real (pt-BR), e.g. `R$ 12.450,00`.
 * Normalizes non-breaking spaces to regular spaces for predictable layout & testing.
 */
export function formatBRL(value: number, options: FormatBRLOptions = {}): string {
  const { masked = false, compact = false, showSign = false } = options;
  // Less than one real would read as nothing
  const decimals = options.decimals ?? (isRounded && Math.abs(value) >= 1 ? 0 : 2);

  if (masked) {
    return MASKED_CURRENCY;
  }

  const safeValue = Number.isFinite(value) ? value : 0;
  const normalized = dropNegativeZero(safeValue, decimals);
  const isNegative = normalized < 0;
  const abs = Math.abs(normalized);

  const prefix = isNegative ? '-' : showSign && normalized > 0 ? '+' : '';

  if (compact) {
    if (abs >= 1_000_000_000) {
      const formatted = (abs / 1_000_000_000).toLocaleString('pt-BR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 2,
      });
      return `${prefix}R$ ${formatted} bi`;
    }
    if (abs >= 1_000_000) {
      const formatted = (abs / 1_000_000).toLocaleString('pt-BR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 2,
      });
      return `${prefix}R$ ${formatted} mi`;
    }
    if (abs >= 10_000) {
      const formatted = (abs / 1_000).toLocaleString('pt-BR', {
        minimumFractionDigits: abs >= 100_000 ? 0 : 1,
        maximumFractionDigits: 1,
      });
      return `${prefix}R$ ${formatted} mil`;
    }
  }

  const formattedNumber = abs.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return `${prefix}R$ ${formattedNumber}`;
}

export interface FormatPercentOptions {
  masked?: boolean;
  showSign?: boolean;
  decimals?: number;
}

/**
 * Formats a percentage value (where 12.5 -> "12,5%").
 */
export function formatPercent(value: number, options: FormatPercentOptions = {}): string {
  const { masked = false, showSign = false, decimals = 1 } = options;

  if (masked) {
    return MASKED_PERCENT;
  }

  const safeValue = Number.isFinite(value) ? value : 0;
  const normalized = dropNegativeZero(safeValue, decimals);
  const isNegative = normalized < 0;
  const abs = Math.abs(normalized);

  const prefix = isNegative ? '-' : showSign && normalized > 0 ? '+' : '';
  const formatted = abs.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return `${prefix}${formatted}%`;
}

/**
 * Formats a plain pt-BR number (e.g. share quantity or index points).
 */
export function formatNumberBR(value: number, decimals = 0, masked = false): string {
  if (masked) return '••••';
  const safeValue = dropNegativeZero(Number.isFinite(value) ? value : 0, decimals);
  return safeValue.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Smart Y-axis BRL tick formatter that avoids duplicate rounded labels
 * (e.g. "R$ 0, R$ 0, R$ 1, R$ 1") when chart values are small (< R$ 10).
 */
export function formatAxisBRL(value: number, maxValue: number, masked = false): string {
  if (masked) return '••';
  const safe = Number.isFinite(value) ? value : 0;
  if (maxValue < 10) {
    return `R$ ${safe.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (maxValue < 100) {
    const isInt = Math.abs(safe - Math.round(safe)) < 0.001;
    return `R$ ${safe.toLocaleString('pt-BR', {
      minimumFractionDigits: isInt ? 0 : 1,
      maximumFractionDigits: 1,
    })}`;
  }
  if (Math.abs(safe) >= 1000) {
    return `R$ ${(safe / 1000).toLocaleString('pt-BR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    })}k`;
  }
  return `R$ ${Math.round(safe).toLocaleString('pt-BR')}`;
}

const MONTHS_FULL = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

const MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function parseYearMonthParts(yyyyMm: string): { year: number; month: number } | null {
  if (!yyyyMm) return null;
  const match = /^(\d{4})-(\d{2})$/.exec(yyyyMm.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

/** Every date in the app: `YYYY-MM-DD` as `18/12/26`. */
export function formatDateBR(isoDate: string): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  return `${pad2(parts.day)}/${pad2(parts.month)}/${String(parts.year).slice(-2)}`;
}

/**
 * Formats a relative date in Portuguese (`Hoje`, `Ontem`, `Há 3 dias`, etc.),
 * falling back to `formatDateBR` beyond 7 days.
 */
export function formatRelativeDateBR(isoDate: string, referenceDate?: string | Date): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;

  const targetUtc = Date.UTC(parts.year, parts.month - 1, parts.day);

  let refUtc: number;
  if (typeof referenceDate === 'string') {
    const refParts = parseIsoDateParts(referenceDate);
    if (refParts) {
      refUtc = Date.UTC(refParts.year, refParts.month - 1, refParts.day);
    } else {
      const d = new Date(referenceDate);
      refUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    }
  } else if (referenceDate instanceof Date) {
    refUtc = Date.UTC(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate()
    );
  } else {
    const now = new Date();
    refUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  }

  const diffDays = Math.round((targetUtc - refUtc) / 86_400_000);

  if (diffDays === 0) return 'Hoje';
  if (diffDays === -1) return 'Ontem';
  if (diffDays === 1) return 'Amanhã';
  if (diffDays < -1 && diffDays >= -7) return `Há ${Math.abs(diffDays)} dias`;
  if (diffDays > 1 && diffDays <= 7) return `Em ${diffDays} dias`;

  return formatDateBR(isoDate);
}

/**
 * Formats `YYYY-MM` into full Portuguese label, e.g. `dezembro 2026`.
 */
export function formatMonthLabel(yyyyMm: string): string {
  const parts = parseYearMonthParts(yyyyMm);
  if (!parts) return yyyyMm;
  return `${MONTHS_FULL[parts.month - 1]} ${parts.year}`;
}

/**
 * Formats `YYYY-MM` into short chart/table label, e.g. `dez/26`.
 */
/** "nov/26, dez/26", or only the ends when there are many: "jan/07 a dez/26". Months in order. */
export function formatMonthList(months: readonly string[]): string {
  if (months.length <= 3) return months.map(formatMonthShort).join(', ');
  return `${formatMonthShort(months[0])} a ${formatMonthShort(months[months.length - 1])}`;
}

export function formatMonthShort(yyyyMm: string): string {
  const parts = parseYearMonthParts(yyyyMm);
  if (!parts) return yyyyMm;
  const yy = String(parts.year).slice(-2);
  return `${MONTHS_SHORT[parts.month - 1]}/${yy}`;
}

/**
 * Shifts a `YYYY-MM` string by `delta` months (positive or negative).
 */
export function shiftMonth(yyyyMm: string, delta: number): string {
  const parts = parseYearMonthParts(yyyyMm);
  if (!parts) return yyyyMm;
  const totalMonths = parts.year * 12 + (parts.month - 1) + delta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12;
  return `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}`;
}

/** The exact time of something in a history: `Hoje, 14:32` or `18/12/26, 14:32`. */
export function formatWhenBR(isoTimestamp: string): string {
  const text = formatDateTimeBR(new Date(isoTimestamp));
  return text.startsWith(formatDateTimeBR(new Date()).slice(0, 8)) ? `Hoje, ${text.slice(-5)}` : text;
}

/**
 * Formats an ISO timestamp for connection sync badges, e.g. `Agora`, `Há 4 min`, `18/12/26, 14:30`.
 */
export function formatSyncTimestampBR(isoTimestamp: string): string {
  if (!isoTimestamp) return 'Nunca';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin >= 0 && diffMin < 1) return 'Agora';
  if (diffMin >= 1 && diffMin < 60) return `Há ${diffMin} min`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours >= 1 && diffHours < 24) return `Há ${diffHours}h`;

  return formatDateTimeBR(date);
}

/** A moment on this computer's clock: `18/12/26, 14:30`. */
export function formatDateTimeBR(date: Date): string {
  const day = `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${String(date.getFullYear()).slice(-2)}`;
  return `${day}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}
