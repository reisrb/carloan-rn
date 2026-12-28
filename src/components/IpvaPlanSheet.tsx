import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { Ipva } from '../types';
import { ipvaService, IpvaPlanInstallmentInput } from '../services/ipvaService';
import { ipvaDueDates, ipvaDueDay, isKnownIpvaCalendar, plateFinal, suggestedIpvaYear } from '../utils/ipvaCalendar';
import { formatDate } from '../utils/date';
import { showAlert, showConfirm } from '../utils/dialogs';
import { CurrencyInput } from './CurrencyInput';
import { PressableScale, SheetModal, StatusPill } from './ui';

interface Props {
  visible: boolean;
  financingId: string;
  /** Current plate of the open car — the due day follows it dynamically. */
  carPlate: string;
  existing: Ipva | null;
  existingYears: number[];
  /** Prefill when creating from the FIPE estimate — fully editable. */
  initialYear?: number;
  initialTotalCents?: number;
  /** True when the prefilled total is an estimate (labelled in UI). */
  estimated?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const COUNT_OPTIONS = [1, 2, 3, 4, 5];

/**
 * Create/edit an IPVA plan: year, total and/or installment value.
 * The plate final is never a form field when the car has a plate —
 * it comes from the car's registration automatically (manual chips
 * only when the car has no plate).
 * (each derives the other) and 1-5 installments whose due dates are
 * generated from the SP calendar for that plate final. Paid
 * installments are preserved exactly when editing.
 */
export const IpvaPlanSheet: React.FC<Props> = ({
  visible, financingId, carPlate, existing, existingYears,
  initialYear, initialTotalCents, estimated, onClose, onSaved,
}) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const [yearText, setYearText] = useState('');
  const [final, setFinal] = useState<number | null>(null);
  const [totalCents, setTotalCents] = useState(0);
  const [installmentCents, setInstallmentCents] = useState(0);
  const [count, setCount] = useState(5);
  const [saving, setSaving] = useState(false);

  const carPlateFinal = plateFinal(carPlate);
  // With a plate registered the final always follows the car; the
  // manual state below only exists for cars without a plate.
  const effectiveFinal = carPlateFinal ?? final;
  const year = parseInt(yearText, 10);
  const yearValid = Number.isFinite(year) && year >= 2020 && year <= 2100;

  const paidExisting = useMemo(
    () => (existing?.installments ?? []).filter(i => i.paidDate != null),
    [existing],
  );
  const paidSumCents = paidExisting.reduce(
    (s, i) => s + Math.round((i.paidAmount ?? i.amount) * 100), 0,
  );
  const unpaidCount = Math.max(0, count - paidExisting.filter(i => i.number <= count).length);

  useEffect(() => {
    if (!visible) return;
    if (existing) {
      setYearText(String(existing.year));
      setFinal(carPlateFinal == null ? existing.plateFinal : null);
      setCount(Math.max(1, existing.installments.length));
      setTotalCents(Math.round(existing.totalAmount * 100));
      const unpaid = existing.installments.find(i => i.paidDate == null);
      setInstallmentCents(Math.round((unpaid?.amount
        ?? existing.totalAmount / Math.max(1, existing.installments.length)) * 100));
    } else {
      // Creating: an estimate prefill (year + total) is just a
      // starting point — every field stays editable before saving.
      const total = initialTotalCents ?? 0;
      // Suggest the next year with nothing registered yet (same
      // skip-registered logic as the estimate). New installments
      // are always born open — paidDate stays null until he marks
      // each one as paid.
      let y = initialYear ?? suggestedIpvaYear();
      if (initialYear == null) {
        const registered = new Set(existingYears);
        while (registered.has(y)) y += 1;
      }
      setYearText(String(y));
      setFinal(null);
      setCount(5);
      setTotalCents(total);
      setInstallmentCents(total > 0 ? Math.round(total / 5) : 0);
    }
    // Prefill once per opening; carPlateFinal is read at that moment so a
    // plate change is picked up on the next opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, existing]);

  const deriveInstallment = (total: number, n: number) => {
    const unpaid = Math.max(0, n - paidExisting.filter(i => i.number <= n).length);
    if (!unpaid) { setInstallmentCents(0); return; }
    setInstallmentCents(Math.max(0, Math.round((total - paidSumCents) / unpaid)));
  };

  const onTotalChange = (cents: number) => {
    setTotalCents(cents);
    deriveInstallment(cents, count);
  };

  const onInstallmentChange = (cents: number) => {
    setInstallmentCents(cents);
    setTotalCents(paidSumCents + cents * unpaidCount);
  };

  const onCountChange = (n: number) => {
    setCount(n);
    deriveInstallment(totalCents, n);
  };

  /** Preview rows: paid ones preserved, unpaid split the remaining total. */
  const preview = useMemo(() => {
    if (!yearValid || effectiveFinal == null) return [];
    const dueDates = ipvaDueDates(year, effectiveFinal, count);
    const remainingCents = totalCents - paidSumCents;
    const base = unpaidCount > 0 ? Math.floor(remainingCents / unpaidCount) : 0;
    let unpaidSeen = 0;
    return Array.from({ length: count }, (_, idx) => {
      const number = idx + 1;
      const paid = paidExisting.find(i => i.number === number);
      if (paid) {
        return {
          number, dueDate: paid.dueDate, paid: true,
          amountCents: Math.round((paid.paidAmount ?? paid.amount) * 100),
        };
      }
      unpaidSeen += 1;
      const amountCents = unpaidSeen === unpaidCount
        ? remainingCents - base * (unpaidCount - 1)
        : base;
      return { number, dueDate: dueDates[idx], paid: false, amountCents };
    });
  }, [yearValid, year, effectiveFinal, count, totalCents, paidSumCents, unpaidCount, paidExisting]);

  const save = async () => {
    if (!yearValid) { showAlert('Erro', 'Informe o ano do IPVA.'); return; }
    if (effectiveFinal == null) { showAlert('Erro', 'Cadastre a placa do carro ou escolha o final da placa para calcular os vencimentos.'); return; }
    if (totalCents <= 0) { showAlert('Erro', 'Informe o valor total ou o valor da parcela.'); return; }
    if (!existing && existingYears.includes(year)) {
      showAlert('IPVA já cadastrado', `Já existe um IPVA de ${year} para este carro. Edite o existente.`);
      return;
    }
    const maxPaidNumber = Math.max(0, ...paidExisting.map(i => i.number));
    if (count < maxPaidNumber) {
      showAlert('Erro', `A parcela ${maxPaidNumber} já está paga, então o IPVA precisa ter pelo menos ${maxPaidNumber} parcelas.`);
      return;
    }
    if (unpaidCount > 0 && totalCents - paidSumCents <= 0) {
      showAlert('Erro', 'O valor total precisa ser maior que o que já foi pago.');
      return;
    }
    const installments: IpvaPlanInstallmentInput[] = preview.map(row => {
      const current = existing?.installments.find(i => i.number === row.number);
      return {
        id: current?.id,
        number: row.number,
        dueDate: row.dueDate,
        amount: row.amountCents / 100,
        paidDate: current?.paidDate ?? null,
        paidAmount: current?.paidAmount ?? null,
        note: current?.note ?? null,
      };
    });
    setSaving(true);
    try {
      await ipvaService.savePlan({
        existingId: existing?.id,
        financingId,
        year,
        totalAmount: totalCents / 100,
        plateFinal: effectiveFinal,
        installments,
      });
      onSaved();
    } catch (e: any) {
      showAlert('Erro ao salvar', e?.message ?? 'Tente novamente');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!existing) return;
    showConfirm(
      `Excluir IPVA ${existing.year}?`,
      'As parcelas e os pagamentos registrados serão removidos.',
      'Excluir',
      async () => {
        try {
          await ipvaService.remove(existing.id);
          onSaved();
        } catch (e: any) {
          showAlert('Erro ao excluir', e?.message ?? 'Tente novamente');
        }
      },
    );
  };

  const dueDay = yearValid && effectiveFinal != null ? ipvaDueDay(year, effectiveFinal) : null;

  return (
    <SheetModal visible={visible} onClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={{ flex: 1, backgroundColor: theme.bg }}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{existing ? `Editar IPVA ${existing.year}` : 'Adicionar IPVA'}</Text>
          <TouchableOpacity activeOpacity={0.75} onPress={onClose} style={styles.closeBtn} accessibilityLabel="Fechar">
            <Ionicons name="close" size={20} color={theme.text} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.body, contentStyle]} keyboardShouldPersistTaps="handled">
          {estimated && !existing && (
            <View style={styles.card}>
              <View style={styles.estimatedRow}>
                <Text style={styles.estimatedTitle}>Valor estimado</Text>
                <StatusPill label="Estimado" tone="warning" />
              </View>
              <Text style={styles.caption}>
                Total calculado pela tabela FIPE. Altere o valor total, as parcelas
                ou o ano se o valor real for outro — ao salvar, vira o IPVA
                cadastrado do ano, sem selo de estimado.
              </Text>
            </View>
          )}
          <View style={styles.card}>
            <Text style={styles.inputLabel}>Ano</Text>
            <TextInput
              style={styles.bigInput}
              value={yearText}
              onChangeText={t => setYearText(t.replace(/\D/g, '').slice(0, 4))}
              keyboardType="numeric"
              placeholder="2027"
              placeholderTextColor={theme.textTertiary}
              maxLength={4}
              selectTextOnFocus
            />
            {carPlateFinal == null && (
              <>
                <Text style={styles.inputLabel}>Final da placa</Text>
                <View style={styles.chipsRow}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => (
                    <PressableScale
                      key={n}
                      onPress={() => setFinal(n)}
                      style={[styles.finalChip, final === n ? styles.chipActive : {}]}
                      accessibilityLabel={`Final ${n}`}
                    >
                      <Text style={[styles.chipText, final === n && styles.chipTextActive]}>{n}</Text>
                    </PressableScale>
                  ))}
                </View>
              </>
            )}
            <Text style={styles.caption}>
              {carPlateFinal == null
                ? 'Este carro não tem placa cadastrada — cadastre a placa no carro para o vencimento vir automático, ou escolha o final acima.'
                : `Final ${carPlateFinal} · pela placa do carro${dueDay ? ` — vencimento todo dia ${dueDay}` : ''} (calendário SP).`}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.inputLabel}>Valor total</Text>
            <View style={styles.bigInputWrap}>
              <CurrencyInput cents={totalCents} onChange={onTotalChange} bold />
            </View>
            <Text style={styles.inputLabel}>Parcelas</Text>
            <View style={styles.chipsRow}>
              {COUNT_OPTIONS.map(n => (
                <PressableScale
                  key={n}
                  onPress={() => onCountChange(n)}
                  style={[styles.countChip, count === n ? styles.chipActive : {}]}
                  accessibilityLabel={n === 1 ? 'À vista' : `${n} parcelas`}
                >
                  <Text style={[styles.chipText, count === n && styles.chipTextActive]}>
                    {n === 1 ? 'À vista' : `${n}x`}
                  </Text>
                </PressableScale>
              ))}
            </View>
            {count > 1 && (
              <>
                <Text style={styles.inputLabel}>Valor da parcela</Text>
                <View style={styles.bigInputWrap}>
                  <CurrencyInput cents={installmentCents} onChange={onInstallmentChange} />
                </View>
              </>
            )}
            <Text style={styles.caption}>
              {count === 1
                ? 'Cota única: em janeiro com 3% de desconto em SP; em fevereiro, no mesmo dia, sem desconto. Ajuste o vencimento da parcela se pagar em fevereiro.'
                : totalCents > 0
                  ? `À vista em janeiro tem 3% de desconto em SP: ${formatBRL((totalCents / 100) * 0.97)} se o total for o valor cheio.`
                  : 'Informe o total ou o valor da parcela — o outro é calculado.'}
            </Text>
          </View>

          {preview.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.previewTitle}>
                {count === 1 ? 'VENCIMENTO' : 'PARCELAS'}
              </Text>
              {preview.map(row => (
                <View key={row.number} style={styles.previewRow}>
                  <Text style={styles.previewNumber} numberOfLines={1}>
                    {count === 1 ? 'Cota única' : `Parcela ${row.number}`}
                  </Text>
                  <Text style={styles.previewDate}>{formatDate(row.dueDate)}</Text>
                  {row.paid && <StatusPill label="Paga" tone="success" />}
                  <Text style={styles.previewAmount}>
                    {row.amountCents > 0 ? formatBRL(row.amountCents / 100) : '—'}
                  </Text>
                </View>
              ))}
              {!existing && (
                <Text style={styles.caption}>
                  As parcelas nascem em aberto — marque cada uma como paga quando pagar.
                </Text>
              )}
              <Text style={styles.caption}>
                {yearValid && isKnownIpvaCalendar(year)
                  ? `Vencimentos pelo calendário oficial de SP para ${year}. Cada parcela pode ser ajustada depois, tocando nela.`
                  : 'Vencimentos estimados pelo padrão de SP — confira o decreto do ano e ajuste cada parcela tocando nela, se precisar.'}
              </Text>
            </View>
          )}

          <PressableScale
            onPress={save}
            disabled={saving}
            style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]}
            accessibilityLabel="Salvar IPVA"
          >
            {saving
              ? <ActivityIndicator color={theme.onPrimary} />
              : <Text style={styles.saveBtnText}>Salvar IPVA</Text>}
          </PressableScale>

          {existing && (
            <TouchableOpacity activeOpacity={0.75} onPress={remove} style={styles.deleteWrap}>
              <Text style={styles.deleteText}>Excluir IPVA {existing.year}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SheetModal>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: theme.separator, marginTop: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 },
  headerTitle: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, color: theme.text },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: theme.card,
    alignItems: 'center', justifyContent: 'center',
  },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { backgroundColor: theme.card, borderRadius: 24, padding: 16, gap: 10 },
  inputLabel: { fontSize: 13, fontWeight: '600', color: theme.textSecondary },
  bigInputWrap: { backgroundColor: theme.cardElevated, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4 },
  bigInput: { backgroundColor: theme.cardElevated, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, fontWeight: '700', color: theme.text },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  finalChip: {
    width: 44, height: 40, borderRadius: 999, backgroundColor: theme.cardElevated,
    alignItems: 'center', justifyContent: 'center',
  },
  countChip: {
    paddingHorizontal: 16, height: 40, borderRadius: 999, backgroundColor: theme.cardElevated,
    alignItems: 'center', justifyContent: 'center',
  },
  chipActive: { backgroundColor: theme.primary },
  chipText: { fontSize: 15, fontWeight: '700', color: theme.textSecondary },
  chipTextActive: { color: theme.onPrimary },
  caption: { fontSize: 12, lineHeight: 17, color: theme.textSecondary },
  estimatedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  estimatedTitle: { flexShrink: 1, fontSize: 15, fontWeight: '800', color: theme.text },
  previewTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, color: theme.textSecondary },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  previewNumber: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600', color: theme.text },
  previewDate: { flexShrink: 0, fontSize: 13, color: theme.textSecondary },
  previewAmount: { flexShrink: 0, fontSize: 15, fontWeight: '700', color: theme.text, textAlign: 'right' },
  saveBtn: { backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: theme.onPrimary },
  deleteWrap: { alignItems: 'center', paddingVertical: 10 },
  deleteText: { fontSize: 15, fontWeight: '600', color: theme.danger },
});
