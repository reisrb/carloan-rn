import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, KeyboardAvoidingView, Platform, Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { fuelService } from '../services/fuelService';
import { financingService } from '../services/financingService';
import { FuelFillup } from '../types';
import { CurrencyInput } from './CurrencyInput';
import { formatDate, parseDate } from '../utils/date';
import { showAlert, showConfirm } from '../utils/dialogs';
import { PressableScale, StatusPill } from './ui';

interface Props {
  visible: boolean;
  financingId: string;
  existing?: FuelFillup | null;
  lastOdometer: number | null;
  carCurrentKm: number | null;
  onClose: () => void;
  onSaved: () => void;
}

const dateMask = (t: string): string => {
  const d = t.replace(/\D/g, '').slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
};
// Right-to-left decimal masks: liters "45,678" (3 dec), km "123.456" (int).
const litersMask = (t: string): string => {
  const d = t.replace(/\D/g, '').slice(0, 6);
  if (!d) return '';
  const p = d.padStart(4, '0');
  const int = p.slice(0, -3).replace(/^0+(?=\d)/, '') || '0';
  return `${int},${p.slice(-3)}`;
};
const kmMask = (t: string): string => {
  const d = t.replace(/\D/g, '').slice(0, 7);
  if (!d) return '';
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const digitsToNum = (t: string, div: number) => (parseInt(t.replace(/\D/g, '') || '0', 10) || 0) / div;

export const AddFuelSheet: React.FC<Props> = ({ visible, financingId, existing, lastOdometer, carCurrentKm, onClose, onSaved }) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();
  const [local, setLocal] = useState('');
  const [flag, setFlag] = useState('');
  const [fuelType, setFuelType] = useState('');
  const [dateText, setDateText] = useState('');
  const [cents, setCents] = useState(0);
  const [litersText, setLitersText] = useState('');
  const [kmText, setKmText] = useState('');
  const [fullTank, setFullTank] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [priceText, setPriceText] = useState('');

  useEffect(() => {
    if (!visible) return;
    if (existing) {
      setLocal(existing.local ?? '');
      setFlag(existing.flag ?? '');
      setFuelType(existing.fuelType ?? '');
      setDateText(existing.date != null ? formatDate(existing.date) : '');
      setCents(Math.round(existing.totalValue * 100));
      setLitersText(existing.liters != null ? litersMask(String(Math.round(existing.liters * 1000))) : '');
      setPriceText(existing.liters && existing.liters > 0 ? String(Math.round((existing.totalValue / existing.liters) * 100)) : '');
      setKmText(existing.km != null ? kmMask(String(Math.round(existing.km))) : '');
      setFullTank(existing.fullTank);
    } else {
      setLocal(''); setFlag(''); setFuelType(''); setDateText(''); setCents(0);
      setLitersText(''); setKmText(''); setFullTank(true); setPriceText('');
    }
  }, [visible, existing]);

  const liters = digitsToNum(litersText, 1000);
  const km = kmText ? parseInt(kmText.replace(/\D/g, ''), 10) : null;
  const pricePerLiter = liters > 0 ? cents / 100 / liters : 0;
  const priceInput = digitsToNum(priceText, 100);
  const onPriceChange = (t: string) => {
    const digits = t.replace(/\D/g, '').slice(0, 5);
    setPriceText(digits);
    const price = digitsToNum(digits, 100);
    if (price > 0 && cents > 0) {
      setLitersText(litersMask(String(Math.round((cents / 100 / price) * 1000))));
    }
  };
  const bumpKm = (delta: number) => {
    const base = km ?? carCurrentKm ?? lastOdometer ?? 0;
    setKmText(kmMask(String(Math.max(0, base + delta))));
  };

  const save = async () => {
    if (cents <= 0) { showAlert('Erro', 'Informe o valor do abastecimento.'); return; }
    if (km !== null && lastOdometer !== null && km < lastOdometer && (!existing || existing.km !== km)) {
      showAlert('Odômetro inválido', `O odômetro informado é menor que o último registrado (${lastOdometer.toLocaleString('pt-BR')} km). Corrija o valor antes de salvar.`);
      return;
    }
    setSaving(true);
    try {
      const input = {
        local: local.trim() || null,
        flag: flag.trim() || null,
        fuelType: fuelType.trim() || null,
        date: parseDate(dateText),
        totalValue: cents / 100,
        liters: liters || null,
        km,
        kmDriven: existing?.kmDriven ?? null,
        fullTank,
      };
      if (existing) await fuelService.update(existing.id, input);
      else await fuelService.create(financingId, input);

      if (km !== null && carCurrentKm !== null && km > carCurrentKm) {
        showConfirm(
          'Atualizar quilometragem?',
          `O odômetro informado (${km.toLocaleString('pt-BR')} km) é maior que o registrado no carro (${carCurrentKm.toLocaleString('pt-BR')} km). Atualizar o km do carro?`,
          'Atualizar',
          () => { financingService.updateKm(financingId, km).catch(() => null); },
        );
      }
      onSaved();
    } catch (e: any) {
      showAlert('Erro ao salvar', e?.message ?? 'Tente novamente');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, backgroundColor: '#F2F2F7' }}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.headerTitle}>{existing ? 'Editar abastecimento' : 'Abastecimento'}</Text>
            <TouchableOpacity onPress={() => setShowInfo(true)}>
              <Ionicons name="information-circle-outline" size={20} color={theme.accentDark} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} color="#6B6B72" /></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.body, contentStyle]} keyboardShouldPersistTaps="handled">
          <View style={styles.note}>
            <Ionicons name="information-circle-outline" size={18} color={theme.accentDark} />
            <Text style={styles.noteText}>
              Informe <Text style={styles.noteBold}>o odômetro atual</Text> e marque <Text style={styles.noteBold}>tanque cheio</Text> quando completar o tanque. Abastecimentos parciais entram na conta do próximo tanque cheio.
            </Text>
          </View>

          <View style={styles.card}>
            <TextInput style={styles.input} value={local} onChangeText={setLocal} placeholder="Local (cidade / bairro)" placeholderTextColor="#AEAEB2" />
            <View style={styles.sep} />
            <TextInput style={styles.input} value={flag} onChangeText={setFlag} placeholder="Bandeira (ex: Shell)" placeholderTextColor="#AEAEB2" />
          </View>

          <View style={styles.chips}>
            {['Shell', 'Ipiranga', 'Petrobras', 'Ale', 'Vibra', 'Rodoil', 'Gulf'].map(f => (
              <TouchableOpacity key={f} style={[styles.chip, flag === f && styles.chipActive]} onPress={() => setFlag(f)}>
                <Text style={[styles.chipText, flag === f && styles.chipTextActive]}>{f}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.card}>
            <TextInput style={styles.input} value={fuelType} onChangeText={setFuelType} placeholder="Tipo de combustível" placeholderTextColor="#AEAEB2" />
          </View>
          <View style={styles.chips}>
            {['Comum', 'Aditivada', 'Podium', 'Álcool', 'Diesel', 'GNV'].map(t => (
              <TouchableOpacity key={t} style={[styles.chip, fuelType === t && styles.chipActive]} onPress={() => setFuelType(t)}>
                <Text style={[styles.chipText, fuelType === t && styles.chipTextActive]}>{t}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Combustível</Text>
            <Text style={styles.inputLabel}>Valor pago em R$ *</Text>
            <View style={styles.bigInputWrap}><CurrencyInput cents={cents} onChange={setCents} darkText /></View>
            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Preço por litro em R$</Text>
                <TextInput
                  style={styles.bigInput}
                  value={priceInput > 0 ? priceInput.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                  onChangeText={onPriceChange}
                  keyboardType="numeric"
                  placeholder="0,00"
                  placeholderTextColor="#AEAEB2"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Litros abastecidos</Text>
                <TextInput style={styles.bigInput} value={litersText} onChangeText={t => setLitersText(litersMask(t))} keyboardType="numeric" placeholder="0,000" placeholderTextColor="#AEAEB2" />
              </View>
            </View>
            <Text style={styles.fieldHint}>Informe valor e preço por litro — os litros são calculados automaticamente (e continuam editáveis).</Text>
          </View>

          <Text style={styles.sectionHeader}>CONSUMO</Text>
          <View style={styles.card}>
            <Text style={styles.inputLabel}>Quilometragem</Text>
            <View style={styles.kmRow}>
              <TextInput style={[styles.bigInput, { flex: 1 }]} value={kmText} onChangeText={t => setKmText(kmMask(t))} keyboardType="numeric" placeholder="0" placeholderTextColor="#AEAEB2" />
              <PressableScale onPress={() => bumpKm(-50)} style={styles.bumpBtn}><Text style={styles.bumpText}>-50 km</Text></PressableScale>
              <PressableScale onPress={() => bumpKm(50)} style={[styles.bumpBtn, styles.bumpBtnDark]}><Text style={[styles.bumpText, { color: '#FFFFFF' }]}>+50 km</Text></PressableScale>
            </View>
            <Text style={styles.fieldHint}>Total de km no painel do carro agora — não é quanto você rodou desde o último abastecimento.</Text>
            <View style={styles.sep} />
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Enchi o tanque</Text>
              <Switch
                value={fullTank}
                onValueChange={setFullTank}
                trackColor={{ false: '#D8D8DE', true: '#000000' }}
                thumbColor="#FFFFFF"
              />
            </View>
            <Text style={styles.fieldHint}>Ligue só quando encher o tanque até a boca. Abastecimento parcial fica desligado — a média fecha certa no próximo tanque cheio.</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Data</Text>
              <TextInput style={styles.inlineInput} value={dateText} onChangeText={t => setDateText(dateMask(t))} keyboardType="numeric" placeholder="dd/mm/aaaa" placeholderTextColor={theme.textTertiary} maxLength={10} />
            </View>
          </View>

          {(liters > 0 || cents > 0) && (
            <View style={styles.calcCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.calcLabel}>CÁLCULO AUTOMÁTICO{fuelType ? ` · ${fuelType.toUpperCase()}` : ''}</Text>
                <Text style={styles.calcValue}>{liters > 0 ? `${liters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L` : '—'}</Text>
                <Text style={styles.calcSub}>
                  {formatBRL(cents / 100)}{pricePerLiter > 0 ? ` · ${formatBRL(pricePerLiter)}/L` : ''}
                </Text>
              </View>
              {fullTank && <StatusPill label="Tanque cheio" tone="success" icon="checkmark" />}
            </View>
          )}

          <PressableScale onPress={save} disabled={saving} style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveBtnText}>Salvar abastecimento</Text>}
          </PressableScale>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={showInfo} transparent animationType="fade" onRequestClose={() => setShowInfo(false)}>
        <View style={styles.infoOverlay}>
          <View style={styles.infoModal}>
            <View style={styles.infoModalHeader}>
              <Ionicons name="information-circle" size={22} color={theme.accentDark} />
              <Text style={styles.infoModalTitle}>Como preencher</Text>
            </View>
            <Text style={styles.infoModalText}>
              <Text style={styles.infoModalBold}>Odômetro:</Text> o total de km do carro agora (o número do painel), não os km rodados desde o último posto.
            </Text>
            <Text style={styles.infoModalText}>
              <Text style={styles.infoModalBold}>Tanque cheio:</Text> marque "Sim" só quando encheu o tanque até a boca. Se abasteceu só uma parte, marque "Não" — esse valor se soma ao próximo tanque cheio pra fechar a média certa.
            </Text>
            <Text style={styles.infoModalText}>
              <Text style={styles.infoModalBold}>Litros e valor pago:</Text> usados pra calcular o preço do litro e, junto com o odômetro, a média de consumo.
            </Text>
            <TouchableOpacity style={styles.infoModalBtn} onPress={() => setShowInfo(false)}>
              <Text style={styles.infoModalBtnText}>Entendi</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </Modal>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#D8D8DE', marginTop: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, paddingTop: 12, backgroundColor: '#F2F2F7' },
  headerTitle: { fontSize: 19, fontWeight: '800', color: '#111111' },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  note: { flexDirection: 'row', gap: 8, backgroundColor: '#FFFFFF', borderRadius: 24, padding: 14 },
  noteText: { flex: 1, fontSize: 13, color: '#3A3A3C', lineHeight: 18 },
  noteBold: { fontWeight: '700' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 16, gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#111111' },
  inputLabel: { fontSize: 13, fontWeight: '600', color: '#6B6B72' },
  bigInputWrap: { backgroundColor: '#F2F2F7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4 },
  bigInput: { backgroundColor: '#F2F2F7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, fontWeight: '700', color: '#111111' },
  twoCol: { flexDirection: 'row', gap: 10 },
  kmRow: { flexDirection: 'row', gap: 8, alignItems: 'stretch', paddingHorizontal: 0 },
  bumpBtn: { backgroundColor: '#F2F2F7', borderRadius: 14, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  bumpBtnDark: { backgroundColor: '#000000' },
  bumpText: { fontSize: 13, fontWeight: '800', color: '#111111' },
  calcCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1C1C1E', borderRadius: 20, padding: 16 },
  calcLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: '#8E8E93' },
  calcValue: { fontSize: 24, fontWeight: '900', color: '#FFFFFF' },
  calcSub: { fontSize: 13, color: '#AEAEB2', fontWeight: '600' },
  input: { fontSize: 16, color: '#111111', paddingHorizontal: 4, paddingVertical: 10 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.06)' },
  sectionHeader: { fontSize: 12, fontWeight: '800', color: '#6B6B72', marginTop: 4, marginBottom: -4, letterSpacing: 0.6 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  fieldLabel: { fontSize: 15, color: '#111111', fontWeight: '600' },
  fieldHint: { fontSize: 12, color: '#8E8E93', lineHeight: 16 },
  inlineInput: { fontSize: 16, color: '#111111', paddingVertical: 10, minWidth: 120, textAlign: 'right' },
  computed: { fontSize: 16, fontWeight: '700', color: theme.accentDark, paddingVertical: 14 },
  segControl: { flexDirection: 'row', backgroundColor: theme.bg, borderRadius: 10, overflow: 'hidden' },
  seg: { paddingHorizontal: 16, paddingVertical: 8, alignItems: 'center' },
  segActive: { backgroundColor: theme.accent },
  segText: { fontSize: 13, fontWeight: '600', color: theme.textSecondary },
  segTextActive: { color: '#000', fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(0,0,0,0.07)' },
  chipActive: { backgroundColor: '#000000', borderColor: '#000000' },
  chipText: { fontSize: 13, fontWeight: '700', color: '#6B6B72' },
  chipTextActive: { color: '#FFFFFF' },
  saveBtn: { backgroundColor: '#000000', borderRadius: 18, paddingVertical: 17, alignItems: 'center', marginTop: 8 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  infoOverlay: { flex: 1, backgroundColor: '#00000070', alignItems: 'center', justifyContent: 'center', padding: 32 },
  infoModal: { width: '100%', maxWidth: 400, backgroundColor: theme.card, borderRadius: 20, padding: 24, gap: 10 },
  infoModalHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  infoModalTitle: { fontSize: 17, fontWeight: '800', color: theme.text },
  infoModalText: { fontSize: 14, color: theme.textSecondary, lineHeight: 20 },
  infoModalBold: { fontWeight: '700', color: theme.text },
  infoModalBtn: { backgroundColor: theme.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  infoModalBtnText: { fontSize: 15, fontWeight: '700', color: '#000' },
});
