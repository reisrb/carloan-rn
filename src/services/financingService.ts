import { supabase, getUserId } from '../lib/supabase';
import { generateId } from '../theme';
import { Financing, FinancingWithInstallments, Installment, Payment, PlateLookup } from '../types';
import { loanCalculator } from './loanCalculator';

type FinancingRow = {
  id: string;
  car_name: string;
  license_plate: string;
  bank: string;
  vehicle_value: number;
  down_payment: number;
  monthly_rate: number;
  total_installments: number;
  first_due_date: number;
  created_at: number;
  car_photo_path: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  color: string | null;
  current_km: number;
  monthly_cost: number;
  tank_liters: number | null;
  // FIPE columns (migration 017) — optional so the app keeps working
  // before that migration runs; select('*') simply omits them.
  fipe_brand_code?: number | null;
  fipe_model_code?: number | null;
  fipe_year_code?: string | null;
  fipe_code?: string | null;
  fipe_brand_name?: string | null;
  fipe_model_name?: string | null;
  fipe_model_year?: number | null;
  fipe_fuel?: string | null;
  fipe_value?: number | null;
  fipe_reference_month?: string | null;
  fipe_updated_at?: number | null;
  ipva_rate?: number | null;
  // Plate lookup cache (migration 018) — optional for the same reason.
  plate_lookup?: PlateLookup | null;
  plate_lookup_at?: number | null;
};

type InstallmentDbRow = {
  id: string;
  financing_id: string;
  number: number;
  due_date: number;
  amount: number;
  principal_amount: number;
  interest_amount: number;
  remaining_balance: number;
};

type PaymentRow = {
  id: string;
  installment_id: string;
  paid_date: number;
  paid_amount: number;
  note: string | null;
  receipt_paths: string[];
};

const toFinancing = (r: FinancingRow): Financing => ({
  id: r.id,
  carName: r.car_name,
  licensePlate: r.license_plate,
  bank: r.bank,
  vehicleValue: r.vehicle_value,
  downPayment: r.down_payment,
  monthlyRate: r.monthly_rate,
  totalInstallments: r.total_installments ?? 0,
  firstDueDate: r.first_due_date,
  createdAt: r.created_at,
  carPhotoPath: r.car_photo_path,
  brand: r.brand,
  model: r.model,
  year: r.year,
  color: r.color,
  currentKm: r.current_km ?? 0,
  monthlyCost: r.monthly_cost ?? 0,
  tankLiters: r.tank_liters ?? null,
  fipe: r.fipe_model_code != null && r.fipe_year_code
    ? {
        brandCode: r.fipe_brand_code ?? 0,
        modelCode: r.fipe_model_code,
        yearCode: r.fipe_year_code,
        fipeCode: r.fipe_code ?? null,
        brandName: r.fipe_brand_name ?? null,
        modelName: r.fipe_model_name ?? '',
        modelYear: r.fipe_model_year ?? null,
        fuel: r.fipe_fuel ?? null,
        value: r.fipe_value ?? null,
        referenceMonth: r.fipe_reference_month ?? null,
        updatedAt: r.fipe_updated_at ?? null,
      }
    : null,
  ipvaRate: r.ipva_rate ?? null,
  plateLookup: r.plate_lookup ?? null,
});

const toPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  installmentId: r.installment_id,
  paidDate: r.paid_date,
  paidAmount: r.paid_amount,
  note: r.note,
  receiptPaths: r.receipt_paths ?? [],
});

const toInstallment = (r: InstallmentDbRow, payment: Payment | null): Installment => ({
  id: r.id,
  financingId: r.financing_id,
  number: r.number,
  dueDate: r.due_date,
  amount: r.amount,
  principalAmount: r.principal_amount,
  interestAmount: r.interest_amount,
  remainingBalance: r.remaining_balance,
  payment,
});

function flatInstallments(amount: number, count: number, firstDueDate: number): InstallmentRowLite[] {
  return Array.from({ length: count }, (_, idx) => {
    const k = idx + 1;
    const d = new Date(firstDueDate);
    d.setMonth(d.getMonth() + k - 1);
    return {
      number: k,
      dueDate: d.getTime(),
      amount,
      principalAmount: amount,
      interestAmount: 0,
      remainingBalance: amount * (count - k),
    };
  });
}

type InstallmentRowLite = ReturnType<typeof loanCalculator.priceTable>[number];

async function insertInBatches(table: string, rows: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 50) {
    const { error } = await supabase.from(table).insert(rows.slice(i, i + 50));
    if (error) throw new Error(error.message);
  }
}

function isMissingPlateColumn(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('plate_lookup') || msg.includes('schema cache');
}

export const financingService = {
  async getAll(): Promise<Financing[]> {
    const userId = await getUserId();
    const { data, error } = await supabase
      .from('financings')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data as FinancingRow[]).map(toFinancing);
  },

  async getByIds(ids: string[]): Promise<Financing[]> {
    if (!ids.length) return [];
    const { data, error } = await supabase
      .from('financings')
      .select('*')
      .in('id', ids);
    if (error) throw new Error(error.message);
    return (data as FinancingRow[]).map(toFinancing);
  },

  async getInstallments(financingId: string): Promise<Installment[]> {
    const { data: instRows, error } = await supabase
      .from('installments')
      .select('*')
      .eq('financing_id', financingId)
      .order('number', { ascending: true });
    if (error) throw new Error(error.message);

    const ids = (instRows as InstallmentDbRow[]).map(r => r.id);
    let payments: PaymentRow[] = [];
    if (ids.length > 0) {
      const { data: payRows, error: payError } = await supabase
        .from('payments')
        .select('*')
        .in('installment_id', ids);
      if (payError) throw new Error(payError.message);
      payments = payRows as PaymentRow[];
    }

    const byInstallment = new Map(payments.map(p => [p.installment_id, toPayment(p)]));
    return (instRows as InstallmentDbRow[]).map(r => toInstallment(r, byInstallment.get(r.id) ?? null));
  },

  async getById(id: string): Promise<FinancingWithInstallments | null> {
    const { data, error } = await supabase
      .from('financings')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const installments = await financingService.getInstallments(id);
    return { ...toFinancing(data as FinancingRow), installments };
  },

  // Create a car with no financing (total_installments = 0).
  async createCar(params: {
    carName: string;
    licensePlate: string;
    brand: string | null;
    model: string | null;
    year: number | null;
    color: string | null;
    currentKm: number;
    monthlyCost: number;
    tankLiters: number | null;
    carPhotoPath: string | null;
    plateLookup?: PlateLookup | null;
  }): Promise<string> {
    const userId = await getUserId();
    const id = generateId();
    const row: Record<string, unknown> = {
      id,
      user_id: userId,
      car_name: params.carName,
      license_plate: params.licensePlate,
      bank: '',
      vehicle_value: 0,
      down_payment: 0,
      monthly_rate: 0,
      total_installments: 0,
      first_due_date: null,
      created_at: Date.now(),
      car_photo_path: params.carPhotoPath,
      brand: params.brand,
      model: params.model,
      year: params.year,
      color: params.color,
      current_km: params.currentKm,
      monthly_cost: params.monthlyCost,
      tank_liters: params.tankLiters,
    };
    if (params.plateLookup !== undefined) {
      row.plate_lookup = params.plateLookup;
      row.plate_lookup_at = params.plateLookup?.lookedUpAt ?? null;
    }
    let { error } = await supabase.from('financings').insert(row);
    if (error && params.plateLookup !== undefined && isMissingPlateColumn(error)) {
      // Migration 018 has not run yet: create the car without the
      // cached lookup instead of failing the whole save.
      delete row.plate_lookup;
      delete row.plate_lookup_at;
      ({ error } = await supabase.from('financings').insert(row));
    }
    if (error) throw new Error(error.message);
    return id;
  },

  // Update car-level fields without touching installments.
  async updateCar(id: string, params: {
    carName: string;
    licensePlate: string;
    brand: string | null;
    model: string | null;
    year: number | null;
    color: string | null;
    currentKm: number;
    monthlyCost: number;
    tankLiters: number | null;
    carPhotoPath: string | null;
    // undefined = leave the cached lookup untouched; null = clear it
    // (e.g. the plate changed after the lookup).
    plateLookup?: PlateLookup | null;
  }): Promise<'saved' | 'plate-missing'> {
    const row: Record<string, unknown> = {
      car_name: params.carName,
      license_plate: params.licensePlate,
      brand: params.brand,
      model: params.model,
      year: params.year,
      color: params.color,
      current_km: params.currentKm,
      monthly_cost: params.monthlyCost,
      tank_liters: params.tankLiters,
      car_photo_path: params.carPhotoPath,
    };
    if (params.plateLookup !== undefined) {
      row.plate_lookup = params.plateLookup;
      row.plate_lookup_at = params.plateLookup?.lookedUpAt ?? null;
    }
    let { error } = await supabase.from('financings').update(row).eq('id', id);
    if (error && params.plateLookup !== undefined && isMissingPlateColumn(error)) {
      // Migration 018 has not run yet: save the car without the
      // cached lookup and tell the caller so it can show the
      // discreet setup note.
      delete row.plate_lookup;
      delete row.plate_lookup_at;
      ({ error } = await supabase.from('financings').update(row).eq('id', id));
      if (error) throw new Error(error.message);
      return 'plate-missing';
    }
    if (error) throw new Error(error.message);
    return 'saved';
  },

  // Update only the current km (used when logging maintenance with a higher reading).
  async updateKm(id: string, currentKm: number): Promise<void> {
    const { error } = await supabase.from('financings').update({ current_km: currentKm }).eq('id', id);
    if (error) throw new Error(error.message);
  },

  // Attach financing to an existing car: set financing fields + generate installments.
  async addFinancing(id: string, params: {
    bank: string;
    vehicleValue: number;
    downPayment: number;
    monthlyRate: number;
    installmentAmount: number;
    totalInstallments: number;
    firstDueDate: number;
    alreadyPaidCount: number;
  }): Promise<void> {
    const userId = await getUserId();

    const financed = params.vehicleValue > 0
      ? Math.max(0, params.vehicleValue - params.downPayment)
      : params.installmentAmount * params.totalInstallments;

    const rows = params.installmentAmount > 0 && params.monthlyRate === 0
      ? flatInstallments(params.installmentAmount, params.totalInstallments, params.firstDueDate)
      : loanCalculator.priceTable(financed, params.monthlyRate, params.totalInstallments, params.firstDueDate);

    const { error } = await supabase.from('financings').update({
      bank: params.bank,
      vehicle_value: params.vehicleValue,
      down_payment: params.downPayment,
      monthly_rate: params.monthlyRate,
      total_installments: params.totalInstallments,
      first_due_date: params.firstDueDate,
    }).eq('id', id);
    if (error) throw new Error(error.message);

    const instRows = rows.map(r => ({
      id: generateId(),
      user_id: userId,
      financing_id: id,
      number: r.number,
      due_date: r.dueDate,
      amount: r.amount,
      principal_amount: r.principalAmount,
      interest_amount: r.interestAmount,
      remaining_balance: r.remainingBalance,
    }));
    await insertInBatches('installments', instRows);

    if (params.alreadyPaidCount > 0) {
      const prepaid = instRows
        .filter(r => r.number <= params.alreadyPaidCount)
        .map(r => ({
          id: generateId(),
          user_id: userId,
          installment_id: r.id,
          paid_date: r.due_date,
          paid_amount: r.amount,
          note: null,
          receipt_paths: [],
        }));
      await insertInBatches('payments', prepaid);
    }
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('financings').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
