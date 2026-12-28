import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform, Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { IpvaInstallment } from '../types';
import { ipvaService } from '../services/ipvaService';
import { CurrencyInput } from './CurrencyInput';
import { formatDate, parseDate } from '../utils/date';
import { showAlert, showConfirm } from '../utils/dialogs';
import { PressableScale, SheetModal } from './ui';

interface Props {
  visible: boolean;
  installment: IpvaInstallment | null;
  /** Total installments in the plan (1 = cota única). */
  totalCount: number;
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
 * Edit one IPVA installment exactly like a financing installment:
 * paid amount + payment date when paid, amount + due date when open.
 * Below Salvar, mark as paid / undo payment as a text action.
 */
export const IpvaInstallmentSheet: React.FC<Props> = ({
  visible, installment, totalCount, onClose, onSaved,
}) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const [cents, setCents] = useState(0);
  const [paidDateText, setPaidDateText] = useState('');
  // An open installment only shows a payment date once he
  // explicitly says he already paid it.
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [dueDateText, setDueDateText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const paid = installment?.paidDate != null;

  useEffect(() => {
    if (!visible || !installment) return;
    setCents(Math.round((installment.paidAmount ?? installment.amount) * 100));
    setPaidDateText(installment.paidDate != null ? formatDate(installment.paidDate) : '');
    setAlreadyPaid(false);
    setDueDateText(formatDate(installment.dueDate));
    setNote(installment.note ?? '');
  }, [visible, installment]);

  const persist = async (markPaid: boolean | null) => {
    if (!installment) return;
    if (cents <= 0) { showAlert('Erro', 'Informe um valor maior que zero.'); return; }
    const dueDate = parseDate(dueDateText);
    if (dueDate == null) { showAlert('Erro', 'Informe o vencimento no formato dd/mm/aaaa.'); return; }
    const willBePaid = markPaid ?? (paid || alreadyPaid);
    let paidDate: number | null = null;
    if (willBePaid) {
      // "Marcar como paga" with no date typed yet means paid today.
      const parsed = paidDateText.trim() ? parseDate(paidDateText) : Date.now();
      if (parsed == null) { showAlert('Erro', 'Informe a data de pagamento no formato dd/mm/aaaa.'); return; }
      paidDate = parsed;
    }
    setSaving(true);
    try {
      await ipvaService.updateInstallment(installment, {
        amount: cents / 100,
        dueDate,
        paidAmount: willBePaid ? cents / 100 : null,
        paidDate,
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
    showConfirm('Desfazer pagamento?', 'A parcela volta a ficar em aberto.', 'Desfazer', () => persist(false));
  };

  const title = totalCount === 1
    ? 'Cota única do IPVA'
    : `Parcela ${installment?.number ?? ''} do IPVA`;

  return (
    <SheetModal visible={visible} onClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={{ flex: 1, backgroundColor: theme.bg }}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{title}</Text>
          <TouchableOpacity activeOpacity={0.75} onPress={onClose} style={styles.closeBtn} accessibilityLabel="Fechar">
            <Ionicons name="close" size={20} color={theme.text} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.body, contentStyle]} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.inputLabel}>{paid || alreadyPaid ? 'Valor pago' : 'Valor da parcela'}</Text>
            <View style={styles.bigInputWrap}>
              <CurrencyInput cents={cents} onChange={setCents} bold />
            </View>

            {!paid && (
              <View style={styles.toggleRow}>
                <View style={styles.toggleTextWrap}>
                  <Text style={styles.toggleLabel}>Já paguei</Text>
                  <Text style={styles.caption}>
                    {alreadyPaid
                      ? 'Vai salvar como paga, na data abaixo.'
                      : 'Desligado, a parcela continua em aberto.'}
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

            <Text style={styles.inputLabel}>Vencimento</Text>
            <TextInput
              style={styles.bigInput}
              value={dueDateText}
              onChangeText={t => setDueDateText(dateMask(t))}
              keyboardType="numeric"
              placeholder="dd/mm/aaaa"
              placeholderTextColor={theme.textTertiary}
              maxLength={10}
              selectTextOnFocus
            />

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
            accessibilityLabel="Salvar parcela"
          >
            {saving
              ? <ActivityIndicator color={theme.onPrimary} />
              : <Text style={styles.saveBtnText}>Salvar parcela</Text>}
          </PressableScale>

          {paid ? (
            <TouchableOpacity activeOpacity={0.75} onPress={undo} style={styles.actionWrap}>
              <Text style={styles.undoText}>Desfazer pagamento</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity activeOpacity={0.75} onPress={() => persist(true)} style={styles.actionWrap}>
              <Text style={styles.markPaidText}>Marcar como paga</Text>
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
  caption: { fontSize: 12, lineHeight: 17, color: theme.textSecondary },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 2 },
  toggleTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  toggleLabel: { fontSize: 15, fontWeight: '700', color: theme.text },
  saveBtn: { backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: theme.onPrimary },
  actionWrap: { alignItems: 'center', paddingVertical: 10 },
  markPaidText: { fontSize: 15, fontWeight: '700', color: theme.success },
  undoText: { fontSize: 15, fontWeight: '600', color: theme.danger },
});
