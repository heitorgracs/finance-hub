const KNOWN_UNITS = new Set([
  'TAEE11',
  'SAPR11',
  'KLBN11',
  'SANB11',
  'BPAC11',
  'BRBI11',
  'ENGI11',
  'ALUP11',
  'IGTI11',
  'TRPL11',
  'CPLE11',
  'RNEW11',
  'SULA11',
]);

/** A unit is a package of shares of one company. Its code ends in 11, as those of funds do. */
export function isStockUnit(ticker: string, name = ''): boolean {
  const code = ticker.trim().toUpperCase();
  return KNOWN_UNITS.has(code) || (/^[A-Z]{4}11$/.test(code) && /\bUNTS?\b/i.test(name));
}
