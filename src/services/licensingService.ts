import { supabase, getUserId } from '../lib/supabase';
import { generateId } from '../theme';
import { Licensing } from '../types';

type LicensingRow = {
  id: string;
  financing_id: string;
  year: number;
  amount: number;
  due_date: number;
  paid_date: number | null;
  paid_amount: number | null;
  note: string | null;
  created_at: number;
};

const toLicensing = (r: LicensingRow): Licensing => ({
  id: r.id,
  financingId: r.financing_id,
  year: r.year,
  amount: r.amount,
  dueDate: r.due_date,
  paidDate: r.paid_date,
  paidAmount: r.paid_amount,
  note: r.note,
  createdAt: r.created_at,
});

/** True when migration 016 has not been run in the Supabase SQL Editor yet. */
export function isLicensingTableMissing(error: unknown): boolean {
  const message = String((error as any)?.message ?? error ?? '');
  return /licensing/i.test(message)
    && /(does not exist|not find|schema cache|relation)/i.test(message);
}

export const licensingService = {
  async listByCar(financingId: string): Promise<Licensing[]> {
    const { data, error } = await supabase
      .from('licensing')
      .select('*')
      .eq('financing_id', financingId)
      .order('year', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as LicensingRow[]).map(toLicensing);
  },

  /** Create or update one year's licensing fee. */
  async save(params: {
    existingId?: string;
    financingId: string;
    year: number;
    amount: number;
    dueDate: number;
    paidDate: number | null;
    paidAmount: number | null;
    note: string | null;
  }): Promise<void> {
    const row = {
      year: params.year,
      amount: params.amount,
      due_date: params.dueDate,
      paid_date: params.paidDate,
      paid_amount: params.paidAmount,
      note: params.note?.trim() || null,
    };
    if (params.existingId) {
      const { error } = await supabase
        .from('licensing')
        .update(row)
        .eq('id', params.existingId);
      if (error) throw new Error(error.message);
    } else {
      const userId = await getUserId();
      const { error } = await supabase.from('licensing').insert({
        id: generateId(),
        user_id: userId,
        financing_id: params.financingId,
        created_at: Date.now(),
        ...row,
      });
      if (error) throw new Error(error.message);
    }
  },

  /** One-tap mark as paid (today, full amount) or undo the payment. */
  async setPaid(licensing: Licensing, paid: boolean): Promise<void> {
    const { error } = await supabase
      .from('licensing')
      .update(paid
        ? { paid_date: Date.now(), paid_amount: licensing.amount }
        : { paid_date: null, paid_amount: null })
      .eq('id', licensing.id);
    if (error) throw new Error(error.message);
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('licensing').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
