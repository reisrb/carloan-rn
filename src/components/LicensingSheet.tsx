import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform, Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { Licensing } from '../types';
import { licensingService } from '../services/licensingService';
import { plateFinal } from '../utils/ipvaCalendar';
import { licensingDueDate, suggestedLicensingYear } from '../utils/licensingCalendar';
import { formatDate, parseDate } from '../utils/date';
import { showAlert, showConfirm } from '../utils/dialogs';
import { CurrencyInput } from './CurrencyInput';
import { PressableScale, SheetModal, StatusPill } from './ui';

interface Props {
  visible: boolean;
  financingId: string;
  /** Current plate of the open car — the due date follows it automatically. */
  carPlate: string;
  existing: Licensing | null;
  existingYears: number[];
  /** Prefill when creating from the estimate — fully editable. */
  initialYear?: number;
  initialCents?: number;
  /** True when the prefilled value is an estimate (labelled in UI). */
  estimated?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const dateMask = (t: string): string => {
  const d = t.replace(/\D/g, '').slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
};

/**
 * Create/edit one year's licenciamento: year + value, with the due
 * date generated from the car's plate final (SP calendar) — the
 * plate final is never a form field when the car has a plate; it is
 * only asked manually when the car has none. Due date stays
 * editable, paid amount/date work like an IPVA installment.
 */
export const LicensingSheet: React.FC<Props> = ({
  visible, financingId, carPlate, existing, existingYears,
  initialYear, initialCents, estimated, onClose, onSaved,
}) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const [yearText, setYearText] = useState('');
  const [manualFinal, setManualFinal] = useState<number | null>(null);
  const [cents, setCents] = useState(0);
  const [dueDateText, setDueDateText] = useState('');
  const [dueTouched, setDueTouched] = useState(false);
  const [paidDateText, setPaidDateText] = useState('');
  // A new (or still open) licenciamento is born UNPAID: the payment
  // date only exists once he explicitly says he already paid.
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const carPlateFinal = plateFinal(carPlate);
  const final = carPlateFinal ?? manualFinal;
  const year = parseInt(yearText, 10);
  const yearValid = Number.isFinite(year) && year >= 2020 && year <= 2100;
  const paid = existing?.paidDate != null;
  const generatedDue = yearValid && final != null ? licensingDueDate(year, final) : null;

  useEffect(() => {
    if (!visible) return;
    if (existing) {
      setYearText(String(existing.year));
      setCents(Math.round((existing.paidAmount ?? existing.amount) * 100));
      setDueDateText(formatDate(existing.dueDate));
      setDueTouched(true);
      setPaidDateText(existing.paidDate != null ? formatDate(existing.paidDate) : '');
      setAlreadyPaid(false);
      setNote(existing.note ?? '');
    } else {
      // Creating: an estimate prefill (year + value) is just a
      // starting point — every field stays editable before saving.
      // Suggest the next year with nothing registered yet (same
      // skip-registered logic as the estimate), never a year that
      // already exists.
      let y = initialYear ?? suggestedLicensingYear(carPlateFinal);
      if (initialYear == null) {
        const registered = new Set(existingYears);
        while (registered.has(y)) y += 1;
      }
      setYearText(String(y));
      setCents(initialCents ?? 0);
      setDueTouched(false);
      setDueDateText(carPlateFinal != null ? formatDate(licensingDueDate(y, carPlateFinal)) : '');
      setPaidDateText('');
      setAlreadyPaid(false);
      setNote('');
    }
    setManualFinal(null);
    // Prefill once per opening; the plate is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, existing]);

  // Keep the due date following year/plate until the user edits it.
  useEffect(() => {
    if (visible && !dueTouched && generatedDue != null) {
      setDueDateText(formatDate(generatedDue));
    }
  }, [visible, dueTouched, generatedDue]);

  const persist = async (markPaid: boolean | null) => {
    if (!yearValid) { showAlert('Erro', 'Informe o ano do licenciamento.'); return; }
    if (final == null) {
      showAlert('Erro', 'Cadastre a placa do carro ou escolha o final da placa para calcular o vencimento.');
      return;
    }
    if (cents <= 0) { showAlert('Erro', 'Informe o valor do licenciamento.'); return; }
    if (!existing && existingYears.includes(year)) {
      showAlert('Licenciamento já cadastrado', `Já existe um licenciamento de ${year} para este carro. Edite o existente.`);
      return;
    }
    const dueDate = parseDate(dueDateText);
    if (dueDate == null) { showAlert('Erro', 'Informe o vencimento no formato dd/mm/aaaa.'); return; }
    const willBePaid = markPaid ?? (paid || alreadyPaid);
    let paidDate: number | null = null;
    if (willBePaid) {
      // "Marcar como pago" with no date typed yet means paid today.
      const parsed = paidDateText.trim() ? parseDate(paidDateText) : Date.now();
      if (parsed == null) { showAlert('Erro', 'Informe a data de pagamento no formato dd/mm/aaaa.'); return; }
      paidDate = parsed;
    }
    setSaving(true);
    try {
      await licensingService.save({
        existingId: existing?.id,
        financingId,
        year,
        amount: cents / 100,
        dueDate,
        paidDate,
        paidAmount: willBePaid ? cents / 100 : null,
        note: note.trim() || null,
      });
      onSaved();
    } catch (e: any) {
      showAlert('Erro ao salvar', e?.message ?? 'Tente novamente');
    } finally {
      setSaving(false);
    }
  };

  const undo = () => {
    showConfirm('Desfazer pagamento?', 'O licenciamento volta a ficar em aberto.', 'Desfazer', () => persist(false));
  };

  const remove = () => {
    if (!existing) return;
    showConfirm(
      `Excluir licenciamento ${existing.year}?`,
      'O registro e o pagamento serão removidos.',
      'Excluir',
      async () => {
        try {
          await licensingService.remove(existing.id);
          onSaved();
        } catch (e: any) {
          showAlert('Erro ao excluir', e?.message ?? 'Tente novamente');
        }
      },
    );
  };

  return (
    <SheetModal visible={visible} onClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={{ flex: 1, backgroundColor: theme.bg }}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.headerTitle}>
            {existing ? `Licenciamento ${existing.year}` : 'Adicionar licenciamento'}
          </Text>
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
                Valor baseado no último licenciamento cadastrado. Altere o valor
                ou o ano se o valor real for outro — ao salvar, vira o
                licenciamento cadastrado do ano, sem selo de estimado.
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
                      onPress={() => setManualFinal(n)}
                      style={[styles.finalChip, manualFinal === n ? styles.chipActive : {}]}
                      accessibilityLabel={`Final ${n}`}
                    >
                      <Text style={[styles.chipText, manualFinal === n && styles.chipTextActive]}>{n}</Text>
                    </PressableScale>
                  ))}
                </View>
              </>
            )}
            <Text style={styles.caption}>
              {carPlateFinal != null
                ? `Final ${carPlateFinal} · pela placa do carro${generatedDue ? ` — vence ${formatDate(generatedDue)}` : ''} (calendário SP).`
                : 'Este carro não tem placa cadastrada — cadastre a placa no carro para o vencimento vir automático, ou escolha o final acima.'}
            </Text>

            <Text style={styles.inputLabel}>{paid || alreadyPaid ? 'Valor pago' : 'Valor'}</Text>
            <View style={styles.bigInputWrap}>
              <CurrencyInput cents={cents} onChange={setCents} bold />
            </View>

            <Text style={styles.inputLabel}>Vencimento</Text>
            <TextInput
              style={styles.bigInput}
              value={dueDateText}
              onChangeText={t => { setDueTouched(true); setDueDateText(dateMask(t)); }}
              keyboardType="numeric"
              placeholder="dd/mm/aaaa"
              placeholderTextColor={theme.textTertiary}
              maxLength={10}
              selectTextOnFocus
            />

            {!paid && (
              <View style={styles.toggleRow}>
                <View style={styles.toggleTextWrap}>
                  <Text style={styles.toggleLabel}>Já paguei</Text>
                  <Text style={styles.caption}>
                    {alreadyPaid
                      ? 'Vai salvar como pago, na data abaixo.'
                      : 'Desligado, salva em aberto.'}
                  </Text>
                </View>
                <Switch
                  value={alreadyPaid}
                  onValueChange={v => {
                    setAlreadyPaid(v);
                    if (v && !paidDateText.trim()) setPaidDateText(formatDate(Date.now()));
                  }}
                  trackColor={{ false: theme.cardElevated, true: theme.primary }}
                  thumbColor={theme.onPrimary}
                  accessibilityLabel="Já paguei"
                />
              </View>
            )}
            {(paid || alreadyPaid) && (
              <>
                <Text style={styles.inputLabel}>Pago em</Text>
                <TextInput
                  style={styles.bigInput}
                  value={paidDateText}
                  onChangeText={t => setPaidDateText(dateMask(t))}
                  keyboardType="numeric"
                  placeholder="dd/mm/aaaa"
                  placeholderTextColor={theme.textTertiary}
                  maxLength={10}
                  selectTextOnFocus
                />
              </>
            )}

            <Text style={styles.inputLabel}>Observação</Text>
            <TextInput
              style={styles.bigInput}
              value={note}
              onChangeText={setNote}
              placeholder="Observação (opcional)"
              placeholderTextColor={theme.textTertiary}
            />
          </View>

          <PressableScale
            onPress={() => persist(null)}
            disabled={saving}
            style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]}
            accessibilityLabel="Salvar licenciamento"
          >
            {saving
              ? <ActivityIndicator color={theme.onPrimary} />
              : <Text style={styles.saveBtnText}>Salvar licenciamento</Text>}
          </PressableScale>

          {existing && (paid ? (
            <TouchableOpacity activeOpacity={0.75} onPress={undo} style={styles.actionWrap}>
              <Text style={styles.undoText}>Desfazer pagamento</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity activeOpacity={0.75} onPress={() => persist(true)} style={styles.actionWrap}>
              <Text style={styles.markPaidText}>Marcar como pago</Text>
            </TouchableOpacity>
          ))}
          {existing && (
            <TouchableOpacity activeOpacity={0.75} onPress={remove} style={styles.actionWrap}>
              <Text style={styles.deleteText}>Excluir licenciamento {existing.year}</Text>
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
  headerTitle: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, color: theme.text },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: theme.card,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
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
  chipActive: { backgroundColor: theme.primary },
  chipText: { fontSize: 15, fontWeight: '700', color: theme.textSecondary },
  chipTextActive: { color: theme.onPrimary },
  caption: { fontSize: 12, lineHeight: 17, color: theme.textSecondary },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 2 },
  toggleTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  toggleLabel: { fontSize: 15, fontWeight: '700', color: theme.text },
  estimatedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  estimatedTitle: { flexShrink: 1, fontSize: 15, fontWeight: '800', color: theme.text },
  saveBtn: { backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: theme.onPrimary },
  actionWrap: { alignItems: 'center', paddingVertical: 10 },
  markPaidText: { fontSize: 15, fontWeight: '700', color: theme.success },
  undoText: { fontSize: 15, fontWeight: '600', color: theme.danger },
  deleteText: { fontSize: 15, fontWeight: '600', color: theme.danger },
});
