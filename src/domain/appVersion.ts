/** One entry per published version in novidades.json, newest first. */
export interface VersionNews {
  version: string;
  date: string;
  items: string[];
}

/** GIT: cloned from the published repository. ZIP: downloaded without Git. DEV: any other repository. */
export type CopyKind = 'GIT' | 'ZIP' | 'DEV';

export const UPDATE_PHASES = ['BACKUP', 'DOWNLOAD', 'PREPARE', 'RESTART'] as const;
export type UpdatePhase = (typeof UPDATE_PHASES)[number];

export interface AppVersionInfo {
  version: string;
  kind: CopyKind;
  /** Only `npm start` can close the app, change its files and open it again. */
  canUpdate: boolean;
  /** Absent while no newer version is known. */
  latest?: { version: string; items: string[] };
  /** Last time the answer arrived. */
  checkedAt?: string;
  checkError?: string;
  phase?: UpdatePhase;
  /** Why the last update did not happen. */
  updateError?: string;
}

const VERSION = /^\d+\.\d+\.\d+$/;

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Throws when the text is not a list of versions, such as an error page. */
export function parseNews(text: string): VersionNews[] {
  const list = JSON.parse(text) as VersionNews[];
  const isValid =
    Array.isArray(list) &&
    list.length > 0 &&
    list.every((v) => VERSION.test(v?.version) && Array.isArray(v.items) && v.items.every((i) => typeof i === 'string'));
  if (!isValid) throw new Error('Lista de versões inválida.');
  return list;
}

/** What somebody on `current` gets by updating, or undefined when there is nothing newer. */
export function getLatest(news: VersionNews[], current: string): AppVersionInfo['latest'] {
  const missing = news.filter((v) => isNewer(v.version, current));
  if (missing.length === 0) return undefined;
  const version = missing.reduce((best, v) => (isNewer(v.version, best) ? v.version : best), missing[0].version);
  return { version, items: missing.flatMap((v) => v.items) };
}
