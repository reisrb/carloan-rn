import { supabase, getUserId } from '../lib/supabase';
import { generateId } from '../theme';

export const installmentService = {
  async markAsPaid(installmentId: string, paidDate: number, paidAmount: number, note: string | null): Promise<void> {
    const userId = await getUserId();
    const { error } = await supabase.from('payments').insert({
      id: generateId(),
      user_id: userId,
      installment_id: installmentId,
      paid_date: paidDate,
      paid_amount: paidAmount,
      note: note?.trim() || null,
      receipt_paths: [],
    });
    if (error) throw new Error(error.message);
  },

  /**
   * Edit an installment with its real data. For a paid installment the
   * edited amount is the amount actually paid (kept in sync on the
   * installment row so list/report/totals agree) and the payment date is
   * editable; the due date is edited separately. For an open installment
   * the amount/due date are edited. No uniqueness or ordering constraint
   * on dates: two installments may share a payment date and months may
   * be skipped.
   *
   * Remaining balances are recomputed from the real amounts when the
   * financing is flat (no interest split): balance after installment k
   * is the sum of the effective amounts (paid amount when paid, amount
   * when open) of every later installment. Price-table financings keep
   * their principal balances untouched.
   */
  async editInstallment(params: {
    financingId: string;
    installmentId: string;
    amount: number;
    dueDate: number;
    paidAmount?: number;
    paidDate?: number;
    note?: string;
  }): Promise<void> {
    const { data: instRows, error: instError } = await supabase
      .from('installments')
      .select('*')
      .eq('financing_id', params.financingId)
      .order('number', { ascending: true });
    if (instError) throw new Error(instError.message);
    const installments = (instRows ?? []) as {
      id: string; number: number; amount: number;
      principal_amount: number; interest_amount: number; remaining_balance: number;
    }[];
    const target = installments.find(i => i.id === params.installmentId);
    if (!target) throw new Error('Parcela não encontrada');

    const ids = installments.map(i => i.id);
    const { data: payRows, error: payError } = await supabase
      .from('payments')
      .select('installment_id, paid_amount')
      .in('installment_id', ids);
    if (payError) throw new Error(payError.message);
    const paidByInstallment = new Map(
      ((payRows ?? []) as { installment_id: string; paid_amount: number }[])
        .map(p => [p.installment_id, p.paid_amount]),
    );
    const isPaid = paidByInstallment.has(params.installmentId);

    const interest = target.interest_amount ?? 0;
    const { error: updError } = await supabase
      .from('installments')
      .update({
        amount: params.amount,
        due_date: params.dueDate,
        principal_amount: interest > 0 ? Math.max(0, params.amount - interest) : params.amount,
      })
      .eq('id', params.installmentId);
    if (updError) throw new Error(updError.message);

    if (isPaid && (params.paidAmount != null || params.paidDate != null || params.note !== undefined)) {
      const paymentUpdate: Record<string, unknown> = {};
      if (params.paidAmount != null) paymentUpdate.paid_amount = params.paidAmount;
      if (params.paidDate != null) paymentUpdate.paid_date = params.paidDate;
      if (params.note !== undefined) paymentUpdate.note = params.note.trim() || null;
      const { error: payUpdError } = await supabase
        .from('payments')
        .update(paymentUpdate)
        .eq('installment_id', params.installmentId);
      if (payUpdError) throw new Error(payUpdError.message);
    }

    const isFlat = installments.every(i => !(i.interest_amount > 0));
    if (isFlat) {
      const effective = installments.map(i => {
        if (i.id === params.installmentId) return params.paidAmount ?? params.amount;
        return paidByInstallment.get(i.id) ?? i.amount;
      });
      let suffix = 0;
      const balances = new Array<number>(installments.length);
      for (let k = installments.length - 1; k >= 0; k--) {
        balances[k] = Math.round(suffix * 100) / 100;
        suffix += effective[k];
      }
      await Promise.all(installments.map(async (inst, k) => {
        if (Math.abs((inst.remaining_balance ?? 0) - balances[k]) < 0.005) return;
        const { error } = await supabase
          .from('installments')
          .update({ remaining_balance: balances[k] })
          .eq('id', inst.id);
        if (error) throw new Error(error.message);
      }));
    }
  },

  async undoPayment(installmentId: string): Promise<void> {
    const { error } = await supabase.from('payments').delete().eq('installment_id', installmentId);
    if (error) throw new Error(error.message);
  },

  async addReceipt(installmentId: string, receiptPath: string): Promise<void> {
    const { data, error } = await supabase
      .from('payments')
      .select('receipt_paths')
      .eq('installment_id', installmentId)
      .single();
    if (error) throw new Error(error.message);
    const paths: string[] = [...(data.receipt_paths ?? []), receiptPath];
    const { error: updError } = await supabase
      .from('payments')
      .update({ receipt_paths: paths })
      .eq('installment_id', installmentId);
    if (updError) throw new Error(updError.message);
  },

  async removeReceipt(installmentId: string, receiptPath: string): Promise<void> {
    const { data, error } = await supabase
      .from('payments')
      .select('receipt_paths')
      .eq('installment_id', installmentId)
      .single();
    if (error) throw new Error(error.message);
    const paths: string[] = (data.receipt_paths ?? []).filter((p: string) => p !== receiptPath);
    const { error: updError } = await supabase
      .from('payments')
      .update({ receipt_paths: paths })
      .eq('installment_id', installmentId);
    if (updError) throw new Error(updError.message);
  },
};
