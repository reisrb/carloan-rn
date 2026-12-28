/**
 * Licenciamento due dates for São Paulo (veículos de passeio e
 * similares), derived dynamically from the plate final of whichever
 * car is open — never hardcoded to one car, and never asked in the
 * form when the car has a plate registered.
 *
 * SP calendar (Detran-SP, confirmed for 2026 and the recurring
 * pattern): the annual fee is due by the last day of the month for
 * the plate final — finals 1-2 in July, 3-4 in August, 5-6 in
 * September, 7-8 in October, 9 in November, 0 in December. It can
 * be paid from January on (antecipado, junto do IPVA). Every
 * generated due date stays editable, so a calendar shift is one
 * tap away.
 */

const MONTH_BY_FINAL: Record<number, number> = {
  1: 6, 2: 6, 3: 7, 4: 7, 5: 8, 6: 8, 7: 9, 8: 9, 9: 10, 0: 11,
};

/** 0-based due month for this plate final in SP. */
export function licensingDueMonth(final: number): number {
  return MONTH_BY_FINAL[final] ?? 11;
}

/** Due-date timestamp: last day of the plate-final month. */
export function licensingDueDate(year: number, final: number): number {
  const month = licensingDueMonth(final);
  return new Date(year, month + 1, 0, 12).getTime();
}

/**
 * Year to prefill when creating: this year's licensing while its
 * deadline is still ahead (or unknown), next year's once it passed.
 */
export function suggestedLicensingYear(final: number | null, now = new Date()): number {
  if (final == null) return now.getFullYear();
  return now.getTime() > licensingDueDate(now.getFullYear(), final)
    ? now.getFullYear() + 1
    : now.getFullYear();
}
