/**
 * IPVA due dates for São Paulo, derived dynamically from the plate final
 * (last digit) of whichever car is open — never hardcoded to one car.
 *
 * SP pattern (automóveis e similares): cota única com 3% de desconto em
 * janeiro ou até 5 parcelas mensais de janeiro a maio, sempre no mesmo
 * dia do mês, definido pelo final da placa; cota única sem desconto em
 * fevereiro, no mesmo dia.
 *
 * Exact January days come from the yearly decree when known:
 * - 2026: Decreto nº 70.087/2025 (final 1 -> dia 12 ... final 0 -> dia 23)
 * - 2027: Decreto nº 70.960/2026 (final 1 -> dia 11 ... final 0 -> dia 22)
 * Other years fall back to the recurring shape of those calendars
 * (business days starting on the second Monday of January, finals
 * 1..9,0 in order) as an estimate. Every generated due date stays
 * editable per installment, so a future decree shift is one tap away.
 */

const DECREE_JANUARY_DAY: Record<number, Record<number, number>> = {
  2026: { 1: 12, 2: 13, 3: 14, 4: 15, 5: 16, 6: 19, 7: 20, 8: 21, 9: 22, 0: 23 },
  2027: { 1: 11, 2: 12, 3: 13, 4: 14, 5: 15, 6: 18, 7: 19, 8: 20, 9: 21, 0: 22 },
};

/** Last digit of a plate (old ABC-1234 or Mercosul ABC1D23), or null. */
export function plateFinal(plate: string | null | undefined): number | null {
  if (!plate) return null;
  const digits = plate.replace(/\D/g, '');
  if (!digits) return null;
  return parseInt(digits.slice(-1), 10);
}

export function isKnownIpvaCalendar(year: number): boolean {
  return year in DECREE_JANUARY_DAY;
}

/** Day of month the IPVA falls due for this plate final in SP. */
export function ipvaDueDay(year: number, final: number): number {
  const known = DECREE_JANUARY_DAY[year]?.[final];
  if (known) return known;
  // Estimate: business days from the second Monday of January,
  // finals 1..9 then 0, matching the shape of the 2026/2027 decrees.
  const order = final === 0 ? 9 : final - 1;
  const jan1 = new Date(year, 0, 1, 12);
  const firstMondayOffset = (8 - jan1.getDay()) % 7; // days until first Monday
  const date = new Date(year, 0, 1 + firstMondayOffset + 7, 12);
  let remaining = order;
  while (remaining > 0) {
    date.setDate(date.getDate() + 1);
    if (date.getDay() !== 0 && date.getDay() !== 6) remaining -= 1;
  }
  return date.getDate();
}

/**
 * Due-date timestamps for `count` installments (1 = cota única em
 * janeiro; 2..5 = janeiro..maio), all on the plate-final day. When that
 * day lands on a weekend in a later month, it rolls to Monday, as the
 * official calendars do.
 */
export function ipvaDueDates(year: number, final: number, count: number): number[] {
  const day = ipvaDueDay(year, final);
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(year, i, day, 12);
    if (date.getDay() === 6) date.setDate(date.getDate() + 2);
    else if (date.getDay() === 0) date.setDate(date.getDate() + 1);
    return date.getTime();
  });
}

/** Year to prefill when creating: from November on, next year's IPVA. */
export function suggestedIpvaYear(now = new Date()): number {
  return now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear();
}
