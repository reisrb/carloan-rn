import { supabase, getUserId } from '../lib/supabase';
import { generateId } from '../theme';
import { Ipva, IpvaInstallment } from '../types';

type IpvaRow = {
  id: string;
  financing_id: string;
  year: number;
  total_amount: number;
  plate_final: number | null;
  created_at: number;
};

type IpvaInstallmentRow = {
  id: string;
  ipva_id: string;
  financing_id: string;
  number: number;
  due_date: number;
  amount: number;
  paid_date: number | null;
  paid_amount: number | null;
  note: string | null;
};

const toInstallment = (r: IpvaInstallmentRow): IpvaInstallment => ({
  id: r.id,
  ipvaId: r.ipva_id,
  financingId: r.financing_id,
  number: r.number,
  dueDate: r.due_date,
  amount: r.amount,
  paidDate: r.paid_date,
  paidAmount: r.paid_amount,
  note: r.note,
});

/** True when migration 015 has not been run in the Supabase SQL Editor yet. */
export function isIpvaTableMissing(error: unknown): boolean {
  const message = String((error as any)?.message ?? error ?? '');
  return /ipva/i.test(message)
    && /(does not exist|not find|schema cache|relation)/i.test(message);
}

export interface IpvaPlanInstallmentInput {
  /** Existing installment id when editing; omit for new rows. */
  id?: string;
  number: number;
  dueDate: number;
  amount: number;
  paidDate: number | null;
  paidAmount: number | null;
  note: string | null;
}

/** Keep ipva.total_amount in sync with the effective installment values. */
async function syncTotal(ipvaId: string): Promise<void> {
  const { data, error } = await supabase
    .from('ipva_installments')
    .select('amount, paid_amount, paid_date')
    .eq('ipva_id', ipvaId);
  if (error) throw new Error(error.message);
  const total = ((data ?? []) as { amount: number; paid_amount: number | null; paid_date: number | null }[])
    .reduce((s, i) => s + (i.paid_date != null ? (i.paid_amount ?? i.amount) : i.amount), 0);
  const { error: updError } = await supabase
    .from('ipva')
    .update({ total_amount: Math.round(total * 100) / 100 })
    .eq('id', ipvaId);
  if (updError) throw new Error(updError.message);
}

export const ipvaService = {
  async listByCar(financingId: string): Promise<Ipva[]> {
    const { data, error } = await supabase
      .from('ipva')
      .select('*')
      .eq('financing_id', financingId)
      .order('year', { ascending: false });
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as IpvaRow[];
    if (!rows.length) return [];
    const { data: instData, error: instError } = await supabase
      .from('ipva_installments')
      .select('*')
      .in('ipva_id', rows.map(r => r.id))
      .order('number', { ascending: true });
    if (instError) throw new Error(instError.message);
    const installments = ((instData ?? []) as IpvaInstallmentRow[]).map(toInstallment);
    return rows.map(r => ({
      id: r.id,
      financingId: r.financing_id,
      year: r.year,
      totalAmount: r.total_amount,
      plateFinal: r.plate_final,
      createdAt: r.created_at,
      installments: installments.filter(i => i.ipvaId === r.id),
    }));
  },

  /**
   * Create or update a whole IPVA plan. Paid installments arrive with
   * their real paid amount/date and are preserved by the caller;
   * installments dropped from the plan are deleted (the UI never drops
   * a paid one).
   */
  async savePlan(params: {
    existingId?: string;
    financingId: string;
    year: number;
    totalAmount: number;
    plateFinal: number | null;
    installments: IpvaPlanInstallmentInput[];
  }): Promise<void> {
    const userId = await getUserId();
    const ipvaId = params.existingId ?? generateId();
    if (params.existingId) {
      const { error } = await supabase
        .from('ipva')
        .update({
          year: params.year,
          total_amount: params.totalAmount,
          plate_final: params.plateFinal,
        })
        .eq('id', ipvaId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from('ipva').insert({
        id: ipvaId,
        user_id: userId,
        financing_id: params.financingId,
        year: params.year,
        total_amount: params.totalAmount,
        plate_final: params.plateFinal,
        created_at: Date.now(),
      });
      if (error) throw new Error(error.message);
    }

    const keepIds = params.installments.map(i => i.id).filter(Boolean) as string[];
    if (params.existingId) {
      const { data: current, error: curError } = await supabase
        .from('ipva_installments')
        .select('id')
        .eq('ipva_id', ipvaId);
      if (curError) throw new Error(curError.message);
      const dropIds = ((current ?? []) as { id: string }[])
        .map(r => r.id)
        .filter(id => !keepIds.includes(id));
      if (dropIds.length) {
        const { error } = await supabase
          .from('ipva_installments')
          .delete()
          .in('id', dropIds);
        if (error) throw new Error(error.message);
      }
    }

    for (const inst of params.installments) {
      const row = {
        number: inst.number,
        due_date: inst.dueDate,
        amount: inst.amount,
        paid_date: inst.paidDate,
        paid_amount: inst.paidAmount,
        note: inst.note?.trim() || null,
      };
      if (inst.id) {
        const { error } = await supabase
          .from('ipva_installments')
          .update(row)
          .eq('id', inst.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase.from('ipva_installments').insert({
          id: generateId(),
          user_id: userId,
          ipva_id: ipvaId,
          financing_id: params.financingId,
          ...row,
        });
        if (error) throw new Error(error.message);
      }
    }
    await syncTotal(ipvaId);
  },

  /** Edit one installment (amount / due date / paid amount+date / note). */
  async updateInstallment(
    installment: IpvaInstallment,
    fields: {
      amount: number;
      dueDate: number;
      paidAmount: number | null;
      paidDate: number | null;
      note: string | null;
    },
  ): Promise<void> {
    const { error } = await supabase
      .from('ipva_installments')
      .update({
        amount: fields.amount,
        due_date: fields.dueDate,
        paid_amount: fields.paidAmount,
        paid_date: fields.paidDate,
        note: fields.note?.trim() || null,
      })
      .eq('id', installment.id);
    if (error) throw new Error(error.message);
    await syncTotal(installment.ipvaId);
  },

  /** One-tap mark as paid (today, full amount) or undo the payment. */
  async setPaid(installment: IpvaInstallment, paid: boolean): Promise<void> {
    const { error } = await supabase
      .from('ipva_installments')
      .update(paid
        ? { paid_date: Date.now(), paid_amount: installment.amount }
        : { paid_date: null, paid_amount: null })
      .eq('id', installment.id);
    if (error) throw new Error(error.message);
    await syncTotal(installment.ipvaId);
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('ipva').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
