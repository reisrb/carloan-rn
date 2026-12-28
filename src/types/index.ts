export type InstallmentStatus = 'paid' | 'open' | 'overdue';

export interface Financing {
  id: string;
  carName: string;
  licensePlate: string;
  bank: string;
  vehicleValue: number;
  downPayment: number;
  monthlyRate: number;
  totalInstallments: number;
  firstDueDate: number;
  createdAt: number;
  carPhotoPath: string | null;
  // Car fields (the financing row IS the car)
  brand: string | null;
  model: string | null;
  year: number | null;
  color: string | null;
  currentKm: number;
  monthlyCost: number;
  tankLiters: number | null;
  /** FIPE version chosen for this car (null until the owner picks one). */
  fipe: FipeInfo | null;
  /** IPVA rate (%) used only for the explicit estimate; null = default. */
  ipvaRate: number | null;
  /** Cached result of the last plate lookup saved with the car. */
  plateLookup: PlateLookup | null;
}

/**
 * Result of a plate lookup (Parallelum plates endpoint, called
 * directly from the app — no account or key), cached per user
 * (plate_lookups) and on the car row (migration 018) so seeing
 * the data again never spends the monthly plate quota
 * (5 lookups/month without a token). The response also carries
 * FIPE price candidates (fipePrices): they only highlight likely
 * versions in the FIPE picker — the owner always confirms, and a
 * chosen version is never replaced automatically.
 */
export interface PlateLookup {
  /** Normalized plate the lookup was made for (no hyphen/space). */
  plate: string;
  vehicle: {
    brand: string | null;
    model: string | null;
    version: string | null;
    year: number | null;
    modelYear: number | null;
    color: string | null;
    fuel: string | null;
    city: string | null;
    state: string | null;
    type: string | null;
  };
  /** FIPE candidates returned with the plate, when present. */
  fipePrices: { codeFipe: string | null; model: string | null; price: string | null }[];
  lookedUpAt: number;
}

/** Monthly plate-quota state shown before the owner tries. */
export interface PlateQuotaState {
  /** Cached lookup for the typed plate, if it was consulted before. */
  cached: PlateLookup | null;
  /** Quota limit/remaining last read from the API headers. */
  quotaLimit: number | null;
  quotaRemaining: number | null;
  /** Epoch ms when the quota frees up, when it is exhausted. */
  nextAvailableAt: number | null;
  /** True when migration 018 has not run (state cannot persist). */
  cacheMissing: boolean;
  /** True when the DB check itself failed: do not spend a lookup. */
  verifyFailed: boolean;
}

export type MaintenanceStatus = 'pending' | 'done';

export interface MaintenanceItem {
  name: string;
  value: number;
}

export interface Maintenance {
  id: string;
  financingId: string;
  status: MaintenanceStatus;
  description: string;
  items: MaintenanceItem[];
  totalValue: number;
  itemValue: number;
  laborValue: number;
  serviceDate: number | null;
  kmAtService: number | null;
  itemPurchaseDate: number | null;
  dueKm: number | null;
  dueDate: number | null;
  receiptPaths: string[];
  createdAt: number;
}

export interface Accessory {
  id: string;
  financingId: string;
  name: string;
  value: number;
  date: number | null;
  createdAt: number;
}

export interface WishlistItem {
  id: string;
  financingId: string;
  name: string;
  estimatedValue: number;
  priority: number;
  notes: string | null;
  createdAt: number;
}

export interface FixedExpense {
  id: string;
  financingId: string;
  name: string;
  value: number;
  createdAt: number;
}

export interface FuelFillup {
  id: string;
  financingId: string;
  local: string | null;
  flag: string | null;
  fuelType: string | null;
  date: number | null;
  totalValue: number;
  liters: number | null;
  km: number | null;
  kmDriven: number | null;
  fullTank: boolean;
  createdAt: number;
}

/** Fuel spend grouped by month, most recent first. */
export function fuelByMonth(fillups: FuelFillup[]): { key: string; label: string; total: number }[] {
  const map = new Map<string, { label: string; total: number }>();
  for (const f of fillups) {
    const d = new Date(f.date ?? f.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
    const cur = map.get(key) ?? { label, total: 0 };
    cur.total += f.totalValue;
    map.set(key, cur);
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, v]) => ({ key, label: v.label, total: v.total }));
}

/** Average fuel spend per month over the last 3 months with fill-ups. */
export function fuelMonthlyAverage(fillups: FuelFillup[]): number {
  const recent = fuelByMonth(fillups).slice(0, 3); // fuelByMonth is most-recent first
  if (!recent.length) return 0;
  return recent.reduce((s, m) => s + m.total, 0) / recent.length;
}

export interface Payment {
  id: string;
  installmentId: string;
  paidDate: number;
  paidAmount: number;
  note: string | null;
  receiptPaths: string[];
}

export interface Installment {
  id: string;
  financingId: string;
  number: number;
  dueDate: number;
  amount: number;
  principalAmount: number;
  interestAmount: number;
  remainingBalance: number;
  payment: Payment | null;
}

export interface FinancingWithInstallments extends Financing {
  installments: Installment[];
}

export function financedAmount(f: Financing): number {
  return f.vehicleValue - f.downPayment;
}

export function installmentStatus(i: Installment): InstallmentStatus {
  if (i.payment) return 'paid';
  return i.dueDate < Date.now() ? 'overdue' : 'open';
}

export function isCurrentMonth(i: Installment): boolean {
  const due = new Date(i.dueDate);
  const now = new Date();
  return due.getFullYear() === now.getFullYear() && due.getMonth() === now.getMonth();
}

export interface InstallmentRow {
  number: number;
  dueDate: number;
  amount: number;
  principalAmount: number;
  interestAmount: number;
  remainingBalance: number;
}

export interface ReduceTermResult {
  newInstallmentCount: number;
  newPayoffDate: number | null;
  totalInterestSaved: number;
}

export interface ReduceMonthlyResult {
  newMonthlyPayment: number;
  savingPerMonth: number;
  totalInterestSaved: number;
}

export interface AmortizationResult {
  selectedNumbers: number[];
  principalToPayNow: number;
  interestSkipped: number;
  reduceTerm: ReduceTermResult;
  reduceMonthly: ReduceMonthlyResult;
}

export interface FinancingShare {
  id: string;
  financingId: string;
  sharedBy: string;
  sharedWithEmail: string;
  sharedWithId: string | null;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
}

// ============================================================
// Car hub helpers
// ============================================================
export function hasFinancing(f: Financing): boolean {
  return f.totalInstallments > 0;
}

/** The unpaid installment due this month, or the next unpaid one. */
export function currentMonthInstallment(installments: Installment[]): Installment | undefined {
  const unpaid = installments.filter(i => !i.payment);
  return unpaid.find(isCurrentMonth) ?? unpaid[0];
}

/** Recurring monthly spend: this month's installment + fixed monthly cost. */
export function monthlyTotal(car: Financing, installments: Installment[]): number {
  const inst = installments.filter(i => !i.payment).find(isCurrentMonth);
  return (inst?.amount ?? 0) + car.monthlyCost;
}

/** Everything already spent: down payment + paid installments + accessories + done maintenance. */
export function accumulatedTotal(
  car: Financing,
  installments: Installment[],
  accessories: Accessory[],
  maintenances: Maintenance[],
): number {
  const paidInstallments = installments.reduce((s, i) => s + (i.payment?.paidAmount ?? 0), 0);
  const acc = accessories.reduce((s, a) => s + a.value, 0);
  const maint = maintenances
    .filter(m => m.status === 'done')
    .reduce((s, m) => s + m.totalValue, 0);
  return car.downPayment + paidInstallments + acc + maint;
}

// ============================================================
// IPVA (per car, per year) — installments mirror the financing ones
// ============================================================
export interface IpvaInstallment {
  id: string;
  ipvaId: string;
  financingId: string;
  number: number;
  dueDate: number;
  amount: number;
  paidDate: number | null;
  paidAmount: number | null;
  note: string | null;
}

export interface Ipva {
  id: string;
  financingId: string;
  year: number;
  totalAmount: number;
  plateFinal: number | null;
  createdAt: number;
  installments: IpvaInstallment[];
}

export function ipvaInstallmentStatus(i: IpvaInstallment): InstallmentStatus {
  if (i.paidDate != null) return 'paid';
  const due = new Date(i.dueDate); due.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime() ? 'overdue' : 'open';
}

export function ipvaPaidTotal(ipva: Ipva): number {
  return ipva.installments.reduce(
    (s, i) => s + (i.paidDate != null ? (i.paidAmount ?? i.amount) : 0), 0);
}

// ============================================================
// Licenciamento (annual licensing fee, per car, per year) —
// single yearly charge mirroring an IPVA installment
// ============================================================
export interface Licensing {
  id: string;
  financingId: string;
  year: number;
  amount: number;
  dueDate: number;
  paidDate: number | null;
  paidAmount: number | null;
  note: string | null;
  createdAt: number;
}

export function licensingStatus(l: Licensing): InstallmentStatus {
  if (l.paidDate != null) return 'paid';
  const due = new Date(l.dueDate); due.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime() ? 'overdue' : 'open';
}

/** Amount actually paid for a licensing fee (0 while open). */
export function licensingPaidAmount(l: Licensing): number {
  return l.paidDate != null ? (l.paidAmount ?? l.amount) : 0;
}

export function ipvaRemainingTotal(ipva: Ipva): number {
  return ipva.installments
    .filter(i => i.paidDate == null)
    .reduce((s, i) => s + i.amount, 0);
}

/** First unpaid installment (by number), if any. */
export function ipvaNextInstallment(ipva: Ipva): IpvaInstallment | undefined {
  return [...ipva.installments]
    .sort((a, b) => a.number - b.number)
    .find(i => i.paidDate == null);
}
