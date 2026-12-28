import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { PressableScale, SheetModal } from './ui';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { fixedExpenseService } from '../services/fixedExpenseService';
import { CurrencyInput } from './CurrencyInput';
import { showAlert } from '../utils/dialogs';

interface Props {
  visible: boolean;
  financingId: string;
  onClose: () => void;
  onSaved: () => void;
}

// IPVA/Licenciamento have their own sections in Gastos — suggesting
// them here would double-count in the monthly composition.
const SUGGESTIONS = ['Seguro', 'Estacionamento', 'Lavagem', 'Pedágio', 'Garagem', 'Financiamento'];

export const AddFixedExpenseSheet: React.FC<Props> = ({ visible, financingId, onClose, onSaved }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const [name, setName] = useState('');
  const [cents, setCents] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (visible) { setName(''); setCents(0); } }, [visible]);

  const save = async () => {
    if (!name.trim()) { showAlert('Erro', 'Informe o nome do gasto.'); return; }
    if (cents <= 0) { showAlert('Erro', 'Informe o valor mensal.'); return; }
    setSaving(true);
    try {
      await fixedExpenseService.create(financingId, name.trim(), cents / 100);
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
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Novo gasto mensal</Text>
          <TouchableOpacity activeOpacity={0.75} onPress={onClose}><Ionicons name="close" size={24} color={theme.textSecondary} /></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.body, contentStyle]} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Nome (ex: Seguro) *" placeholderTextColor={theme.textSecondary} />
            <View style={styles.sep} />
            <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Valor mensal *</Text><CurrencyInput cents={cents} onChange={setCents} /></View>
          </View>

          <View style={styles.chips}>
            {SUGGESTIONS.map(s => (
              <PressableScale key={s} style={styles.chip} onPress={() => setName(s)}>
                <Text style={styles.chipText}>{s}</Text>
              </PressableScale>
            ))}
          </View>

          <PressableScale style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]} onPress={save} disabled={saving}>
            {saving ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={styles.saveBtnText}>Salvar</Text>}
          </PressableScale>
        </ScrollView>
      </KeyboardAvoidingView>
    </SheetModal>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, paddingTop: 20, backgroundColor: theme.bg, },
  headerTitle: { fontSize: 28, fontWeight: '800', color: theme.text },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { backgroundColor: theme.card, borderRadius: 24, overflow: 'hidden' },
  input: { fontSize: 16, color: theme.text, paddingHorizontal: 16, paddingVertical: 14 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginHorizontal: 16 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, gap: 12 },
  fieldLabel: { fontSize: 14, color: theme.text, fontWeight: '500' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 24, backgroundColor: theme.cardElevated },
  chipText: { fontSize: 13, fontWeight: '600', color: theme.text },
  saveBtn: { backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: theme.onPrimary },
});
