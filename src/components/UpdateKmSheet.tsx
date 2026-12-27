import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, ActivityIndicator,
} from 'react-native';
import { useTheme, Theme } from '../theme';
import { financingService } from '../services/financingService';
import { showAlert } from '../utils/dialogs';
import { haptic, PressableScale, SheetModal } from './ui';

interface Props {
  visible: boolean;
  financingId: string;
  currentKm: number;
  onClose: () => void;
  onSaved: () => void;
}

const kmMask = (t: string): string => {
  const d = t.replace(/\D/g, '').slice(0, 7);
  if (!d) return '';
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

/** iOS-style sheet to update the odometer: one direct numeric field. */
export const UpdateKmSheet: React.FC<Props> = ({ visible, financingId, currentKm, onClose, onSaved }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [kmText, setKmText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setKmText(kmMask(String(Math.round(currentKm))));
  }, [visible, currentKm]);

  const km = kmText ? parseInt(kmText.replace(/\D/g, ''), 10) : null;

  const save = async () => {
    if (km === null) { showAlert('Erro', 'Informe a quilometragem.'); return; }
    setSaving(true);
    try {
      await financingService.updateKm(financingId, km);
      haptic();
      onSaved();
    } catch (e: any) {
      showAlert('Erro ao salvar', e?.message ?? 'Tente novamente');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetModal visible={visible} onClose={onClose} variant="bottom">
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <Text style={styles.title}>Atualizar quilometragem</Text>
          <Text style={styles.sub}>Atual: {currentKm.toLocaleString('pt-BR')} km</Text>
          <View style={styles.inputWrap}>
            <TextInput
              style={styles.input}
              value={kmText}
              onChangeText={t => setKmText(kmMask(t))}
              keyboardType="numeric"
              placeholder="0"
              placeholderTextColor={theme.textTertiary}
              selectTextOnFocus
            />
            <Text style={styles.unit}>km</Text>
          </View>
          <PressableScale onPress={save} disabled={saving} style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]}>
            {saving ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={styles.saveText}>Salvar nova leitura</Text>}
          </PressableScale>
        </View>
    </SheetModal>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  sheet: { backgroundColor: theme.card, borderRadius: 28, padding: 20, paddingTop: 10, gap: 8 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: theme.cardElevated, marginBottom: 8 },
  title: { fontSize: 19, fontWeight: '800', color: theme.text },
  sub: { fontSize: 13, color: theme.textSecondary, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: theme.cardElevated,
    borderRadius: 14, paddingHorizontal: 14,
  },
  input: { flex: 1, fontSize: 19, fontWeight: '800', color: theme.text, paddingVertical: 13 },
  unit: { fontSize: 13, color: theme.textSecondary, fontWeight: '600' },
  saveBtn: { backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  saveText: { fontSize: 16, fontWeight: '800', color: theme.onPrimary },
});
