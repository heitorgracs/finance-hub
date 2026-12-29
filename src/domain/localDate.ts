import { groupBy, keepByText } from './stateCache';

const LOCAL_TIME_ZONE = 'America/Sao_Paulo';

const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: LOCAL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date (YYYY-MM-DD) in the user's time zone, not UTC. */
export function todayIso(now: Date = new Date()): string {
  const parts = PARTS.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Current month (YYYY-MM) in the user's time zone. */
export function currentMonth(now: Date = new Date()): string {
  return todayIso(now).slice(0, 7);
}

const DAY_MS = 86_400_000;

/** Days since 1970 of a date, whatever comes after the day; NaN when it is not one. */
export const getDayNumber = keepByText((date) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / DAY_MS);

/** Finds the items up to `days` days away from a date, in the order of the list. */
export function createDayFinder<T extends { date: string }>(list: readonly T[], days: number): (date: string) => T[] {
  const byDay = groupBy([...list.keys()], (i) => getDayNumber(list[i].date));
  return (date) => {
    const day = getDayNumber(date);
    const found: number[] = [];
    for (let i = day - days; i <= day + days; i++) found.push(...(byDay.get(i) ?? []));
    return found.sort((a, b) => a - b).map((i) => list[i]);
  };
}

function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

// Gauss/Meeus algorithm, Gregorian calendar.
function easterMs(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

const holidayCache = new Map<number, Set<string>>();

/** The date so many days after, or before. */
export const addDays = (date: string, days: number): string => toIso(getDayNumber(date) * DAY_MS + days * DAY_MS);

/** Brazilian national bank holidays: days without CDI. */
function bankHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const easter = easterMs(year);
  const days = new Set([
    ...['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map(
      (md) => `${year}-${md}`
    ),
    // Carnival (Mon, Tue), Good Friday, Corpus Christi
    ...[-48, -47, -2, 60].map((offset) => toIso(easter + offset * DAY_MS)),
  ]);
  holidayCache.set(year, days);
  return days;
}

export const isBankHoliday = (date: string): boolean => bankHolidays(Number(date.slice(0, 4))).has(date);

function isBusinessDay(ms: number): boolean {
  const day = new Date(ms);
  const weekday = day.getUTCDay();
  return weekday !== 0 && weekday !== 6 && !bankHolidays(day.getUTCFullYear()).has(toIso(ms));
}

/** The date itself when banks open on it, or the first day they do. */
export function getNextBusinessDay(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  let ms = Date.UTC(year, month - 1, day);
  while (!isBusinessDay(ms)) ms += DAY_MS;
  return toIso(ms);
}

/** Business days (YYYY-MM-DD) of a month, in order. */
export const getBusinessDays = keepByText((month): readonly string[] => {
  const [year, monthNumber] = month.split('-').map(Number);
  const days: string[] = [];
  const end = Date.UTC(year, monthNumber, 1);
  for (let ms = Date.UTC(year, monthNumber - 1, 1); ms < end; ms += DAY_MS) {
    if (isBusinessDay(ms)) days.push(toIso(ms));
  }
  return days;
});
