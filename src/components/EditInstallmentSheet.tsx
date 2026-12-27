import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { Installment } from '../types';
import { installmentService } from '../services/installmentService';
import { CurrencyInput } from './CurrencyInput';
import { formatDate, parseDate } from '../utils/date';
import { showAlert } from '../utils/dialogs';
import { PressableScale, SheetModal } from './ui';

interface Props {
  visible: boolean;
  installment: Installment | null;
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
 * Edit an installment with its real data: paid amount + payment date when
 * paid (due date stays editable separately), amount + due date when open.
 * Dates may repeat or skip months — no uniqueness/order constraints.
 */
export const EditInstallmentSheet: React.FC<Props> = ({ visible, installment, onClose, onSaved }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const [cents, setCents] = useState(0);
  const [paidDateText, setPaidDateText] = useState('');
  const [dueDateText, setDueDateText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const payment = installment?.payment ?? null;

  useEffect(() => {
    if (!visible || !installment) return;
    const value = installment.payment?.paidAmount ?? installment.amount;
    setCents(Math.round(value * 100));
    setPaidDateText(installment.payment ? formatDate(installment.payment.paidDate) : '');
    setDueDateText(formatDate(installment.dueDate));
    setNote(installment.payment?.note ?? '');
  }, [visible, installment]);

  const save = async () => {
    if (!installment) return;
    if (cents <= 0) { showAlert('Erro', 'Informe um valor maior que zero.'); return; }
    const dueDate = parseDate(dueDateText);
    if (dueDate == null) { showAlert('Erro', 'Informe o vencimento no formato dd/mm/aaaa.'); return; }
    let paidDate: number | undefined;
    if (payment) {
      const parsed = parseDate(paidDateText);
      if (parsed == null) { showAlert('Erro', 'Informe a data de pagamento no formato dd/mm/aaaa.'); return; }
      paidDate = parsed;
    }
    setSaving(true);
    try {
      await installmentService.editInstallment({
        financingId: installment.financingId,
        installmentId: installment.id,
        amount: cents / 100,
        dueDate,
        paidAmount: payment ? cents / 100 : undefined,
        paidDate,
        note: payment ? note : undefined,
      });
      onSaved();
    } catch (e: any) {
      showAlert('Erro ao salvar', e?.message ?? 'Tente novamente');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetModal visible={visible} onClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} style={{ flex: 1, backgroundColor: theme.bg }}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.headerTitle}>
            Editar parcela{installment ? ` ${installment.number}` : ''}
          </Text>
          <TouchableOpacity activeOpacity={0.75} onPress={onClose} style={styles.closeBtn} accessibilityLabel="Fechar">
            <Ionicons name="close" size={20} color={theme.text} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.body, contentStyle]} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.inputLabel}>{payment ? 'Valor pago' : 'Valor da parcela'}</Text>
            <View style={styles.bigInputWrap}>
              <CurrencyInput cents={cents} onChange={setCents} />
            </View>

            {payment && (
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

            {payment && (
              <>
                <Text style={styles.inputLabel}>Observação</Text>
                <TextInput
                  style={styles.bigInput}
                  value={note}
                  onChangeText={setNote}
                  placeholder="Observação (opcional)"
                  placeholderTextColor={theme.textTertiary}
                />
              </>
            )}
          </View>

          <PressableScale onPress={save} disabled={saving} style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]} accessibilityLabel="Salvar parcela">
            {saving ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={styles.saveBtnText}>Salvar parcela</Text>}
          </PressableScale>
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
  saveBtn: { backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: theme.onPrimary },
});
