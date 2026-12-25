/**
 * Reads an amount typed by hand in a text field: '1.234,56', '1234,56', '1234.56',
 * '1.234.567,89', '-10', 'R$ 50'. Blank reads as 0, so a field that cannot be blank must
 * check for that itself. Anything else is NaN and must not be saved.
 *
 * '1.234' is ambiguous (1234 in pt-BR, 1.234 in code). It reads as 1234: dots followed by
 * groups of exactly three digits are thousands separators. '1234.567' and '0.125' cannot
 * be thousands, so there the dot is the decimal separator.
 */
export function parseMoney(raw: string): number {
  const text = raw
    .replace(/\s/g, '')
    .replace(/\u2212/g, '-')
    .replace(/^([+-]?)R\$/i, '$1');
  if (!text) return 0;

  const grouped = /^[+-]?[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/;
  if (grouped.test(text)) {
    return Number(text.replace(/\./g, '').replace(',', '.'));
  }
  if (/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(text)) {
    return Number(text.replace(',', '.'));
  }
  return NaN;
}

/**
 * Reads the value of an `<input type="number">`, which always uses a dot for decimals.
 * The browser reports both a blank field and invalid text as '', so '' is NaN here.
 */
export function parseNumberInput(raw: string): number {
  const text = raw.trim();
  if (!text) return NaN;
  const value = Number(text);
  return Number.isFinite(value) ? value : NaN;
}
