import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ActivityIndicator, Animated,
} from 'react-native';
import { useTheme, Theme } from '../theme';
import { financingService } from '../services/financingService';
import { showAlert } from '../utils/dialogs';
import { haptic, PressableScale } from './ui';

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

/** Light iOS-style sheet to update the odometer, with -50/+50 km shortcuts. */
export const UpdateKmSheet: React.FC<Props> = ({ visible, financingId, currentKm, onClose, onSaved }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [kmText, setKmText] = useState('');
  const [saving, setSaving] = useState(false);
  const slide = React.useRef(new Animated.Value(60)).current;

  useEffect(() => {
    if (!visible) return;
    setKmText(kmMask(String(Math.round(currentKm))));
    slide.setValue(60);
    Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
  }, [visible, currentKm, slide]);

  const km = kmText ? parseInt(kmText.replace(/\D/g, ''), 10) : null;
  const bump = (delta: number) => {
    const base = km ?? currentKm;
    setKmText(kmMask(String(Math.max(0, base + delta))));
  };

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
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        <Animated.View style={[styles.sheet, { transform: [{ translateY: slide }] }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Atualizar quilometragem</Text>
          <Text style={styles.sub}>Atual: {currentKm.toLocaleString('pt-BR')} km</Text>
          <View style={styles.row}>
            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                value={kmText}
                onChangeText={t => setKmText(kmMask(t))}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor="#AEAEB2"
              />
              <Text style={styles.unit}>km</Text>
            </View>
            <PressableScale onPress={() => bump(-50)} style={styles.bumpBtn}>
              <Text style={styles.bumpText}>-50 km</Text>
            </PressableScale>
            <PressableScale onPress={() => bump(50)} style={[styles.bumpBtn, styles.bumpBtnDark]}>
              <Text style={[styles.bumpText, { color: '#FFFFFF' }]}>+50 km</Text>
            </PressableScale>
          </View>
          <PressableScale onPress={save} disabled={saving} style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>Salvar nova leitura</Text>}
          </PressableScale>
        </Animated.View>
      </View>
    </Modal>
  );
};

const makeStyles = (_theme: Theme) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end', padding: 12 },
  sheet: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 20, paddingTop: 10, gap: 8 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#D8D8DE', marginBottom: 8 },
  title: { fontSize: 19, fontWeight: '800', color: '#111111' },
  sub: { fontSize: 13, color: '#6B6B72', marginBottom: 6 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  inputWrap: {
    flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#F2F2F7',
    borderRadius: 14, paddingHorizontal: 14,
  },
  input: { flex: 1, fontSize: 19, fontWeight: '800', color: '#111111', paddingVertical: 13 },
  unit: { fontSize: 13, color: '#8E8E93', fontWeight: '600' },
  bumpBtn: {
    backgroundColor: '#F2F2F7', borderRadius: 14, paddingHorizontal: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  bumpBtnDark: { backgroundColor: '#000000' },
  bumpText: { fontSize: 14, fontWeight: '800', color: '#111111' },
  saveBtn: { backgroundColor: '#000000', borderRadius: 24, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  saveText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
});
