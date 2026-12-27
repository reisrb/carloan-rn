import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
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
import { PressableScale, StatusPill, SheetModal } from './ui';
import { FadeInUp } from './animations';

interface Props {
  visible: boolean;
  financingId: string;
  existing?: FuelFillup | null;
  lastOdometer: number | null;
  carCurrentKm: number | null;
  /** Most recent fill-up, used to prefill price/type/flag. */
  lastFillup?: FuelFillup | null;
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
const todayText = (): string => {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${now.getFullYear()}`;
};

/**
 * Simplified fill-up entry, register in seconds:
 * value -> price/liter (liters auto) -> km (prefilled) -> fuel -> full tank -> save.
 * Station/flag live collapsed under "Mais detalhes".
 */
export const AddFuelSheet: React.FC<Props> = ({
  visible, financingId, existing, lastOdometer, carCurrentKm, lastFillup, onClose, onSaved,
}) => {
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
  const [showMore, setShowMore] = useState(false);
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
      setShowMore(Boolean(existing.local || existing.flag));
    } else {
      // Prefill everything we already know: km, last price, type and flag.
      setLocal(lastFillup?.local ?? '');
      setFlag(lastFillup?.flag ?? '');
      setFuelType(lastFillup?.fuelType ?? '');
      setDateText(todayText());
      setCents(0);
      setLitersText('');
      const kmPrefill = carCurrentKm ?? lastOdometer;
      setKmText(kmPrefill != null ? kmMask(String(Math.round(kmPrefill))) : '');
      setFullTank(true);
      setPriceText(
        lastFillup?.liters && lastFillup.liters > 0
          ? String(Math.round((lastFillup.totalValue / lastFillup.liters) * 100))
          : '',
      );
      setShowMore(false);
    }
  }, [visible, existing, carCurrentKm, lastOdometer, lastFillup]);

  const liters = digitsToNum(litersText, 1000);
  const km = kmText ? parseInt(kmText.replace(/\D/g, ''), 10) : null;
  const pricePerLiter = liters > 0 ? cents / 100 / liters : 0;
  const priceInput = digitsToNum(priceText, 100);

  const recalcLiters = (totalCents: number, priceDigits: string) => {
    const price = digitsToNum(priceDigits, 100);
    if (price > 0 && totalCents > 0) {
      setLitersText(litersMask(String(Math.round((totalCents / 100 / price) * 1000))));
    }
  };
  const onCentsChange = (next: number) => {
    setCents(next);
    recalcLiters(next, priceText);
  };
  const onPriceChange = (t: string) => {
    const digits = t.replace(/\D/g, '').slice(0, 5);
    setPriceText(digits);
    recalcLiters(cents, digits);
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

  const remove = () => {
    if (!existing) return;
    showConfirm('Excluir abastecimento?', `${formatBRL(existing.totalValue)} será removido.`, 'Excluir', async () => {
      try { await fuelService.remove(existing.id); onSaved(); }
      catch (e: any) { showAlert('Erro', e?.message ?? 'Tente novamente'); }
    });
  };

  return (
    <SheetModal visible={visible} onClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, backgroundColor: '#F2F2F7' }}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{existing ? 'Editar abastecimento' : 'Abastecimento'}</Text>
          <TouchableOpacity activeOpacity={0.75} onPress={onClose} style={styles.closeBtn} accessibilityLabel="Fechar">
            <Ionicons name="close" size={20} color="#111111" />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={[styles.body, contentStyle]} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.inputLabel}>Valor pago em R$</Text>
            <View style={styles.bigInputWrap}><CurrencyInput cents={cents} onChange={onCentsChange} darkText /></View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Preço por litro</Text>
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
                <Text style={styles.inputLabel}>Litros</Text>
                <TextInput
                  style={styles.bigInput}
                  value={litersText}
                  onChangeText={t => setLitersText(litersMask(t))}
                  keyboardType="numeric"
                  placeholder="0,000"
                  placeholderTextColor="#AEAEB2"
                />
              </View>
            </View>

            <Text style={styles.inputLabel}>Quilometragem</Text>
            <TextInput
              style={styles.bigInput}
              value={kmText}
              onChangeText={t => setKmText(kmMask(t))}
              keyboardType="numeric"
              placeholder="Km no painel agora"
              placeholderTextColor="#AEAEB2"
              selectTextOnFocus
            />

            <Text style={styles.inputLabel}>Combustível</Text>
            <View style={styles.chips}>
              {['Comum', 'Aditivada', 'Podium', 'Álcool', 'Diesel', 'GNV'].map(t => (
                <PressableScale
                  key={t}
                  style={[styles.chip, fuelType === t ? styles.chipActive : {}]}
                  onPress={() => setFuelType(fuelType === t ? '' : t)}
                >
                  <Text style={[styles.chipText, fuelType === t && styles.chipTextActive]}>{t}</Text>
                </PressableScale>
              ))}
            </View>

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
            <View style={styles.sep} />
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Data</Text>
              <TextInput
                style={styles.inlineInput}
                value={dateText}
                onChangeText={t => setDateText(dateMask(t))}
                keyboardType="numeric"
                placeholder="dd/mm/aaaa"
                placeholderTextColor="#AEAEB2"
                maxLength={10}
              />
            </View>
          </View>

          {(liters > 0 || cents > 0) && (
            <FadeInUp index={0} distance={6}><View style={styles.calcCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.calcLabel}>CÁLCULO AUTOMÁTICO{fuelType ? ` · ${fuelType.toUpperCase()}` : ''}</Text>
                <Text style={styles.calcValue}>{liters > 0 ? `${liters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L` : '—'}</Text>
                <Text style={styles.calcSub}>
                  {formatBRL(cents / 100)}{pricePerLiter > 0 ? ` · ${formatBRL(pricePerLiter)}/L` : ''}
                </Text>
              </View>
              {fullTank && <StatusPill label="Tanque cheio" tone="success" icon="checkmark" />}
            </View></FadeInUp>
          )}

          <TouchableOpacity activeOpacity={0.75} style={styles.moreRow} onPress={() => setShowMore(v => !v)}>
            <Text style={styles.moreText}>Mais detalhes</Text>
            <Ionicons name={showMore ? 'chevron-up' : 'chevron-down'} size={18} color="#6B6B72" />
          </TouchableOpacity>
          {showMore && (
            <FadeInUp index={0} distance={6}><View style={styles.card}>
              <TextInput style={styles.input} value={flag} onChangeText={setFlag} placeholder="Bandeira (ex: Shell)" placeholderTextColor="#AEAEB2" />
              <View style={styles.chips}>
                {['Shell', 'Ipiranga', 'Petrobras', 'Ale', 'Vibra', 'Rodoil', 'Gulf'].map(f => (
                  <PressableScale
                    key={f}
                    style={[styles.chip, flag === f ? styles.chipActive : {}]}
                    onPress={() => setFlag(flag === f ? '' : f)}
                  >
                    <Text style={[styles.chipText, flag === f && styles.chipTextActive]}>{f}</Text>
                  </PressableScale>
                ))}
              </View>
              <View style={styles.sep} />
              <TextInput style={styles.input} value={local} onChangeText={setLocal} placeholder="Local (cidade / bairro)" placeholderTextColor="#AEAEB2" />
            </View></FadeInUp>
          )}

          <PressableScale onPress={save} disabled={saving} style={[styles.saveBtn, saving ? { opacity: 0.6 } : {}]}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveBtnText}>Salvar abastecimento</Text>}
          </PressableScale>
          {existing && (
            <TouchableOpacity activeOpacity={0.75} style={styles.deleteRow} onPress={remove} accessibilityLabel="Excluir abastecimento">
              <Text style={styles.deleteText}>Excluir abastecimento</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SheetModal>
  );
};

const makeStyles = (_theme: Theme) => StyleSheet.create({
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#D8D8DE', marginTop: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6, backgroundColor: '#F2F2F7' },
  headerTitle: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, color: '#111111' },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 16, gap: 10 },
  inputLabel: { fontSize: 13, fontWeight: '600', color: '#6B6B72' },
  bigInputWrap: { backgroundColor: '#F2F2F7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4 },
  bigInput: { backgroundColor: '#F2F2F7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, fontWeight: '700', color: '#111111' },
  twoCol: { flexDirection: 'row', gap: 10 },
  calcCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#1C1C1E', borderRadius: 24, padding: 16 },
  calcLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: '#8E8E93' },
  calcValue: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5, color: '#FFFFFF' },
  calcSub: { fontSize: 13, color: '#AEAEB2', fontWeight: '600' },
  input: { fontSize: 16, color: '#111111', paddingHorizontal: 4, paddingVertical: 10 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.06)' },
  fieldRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  fieldLabel: { fontSize: 15, color: '#111111', fontWeight: '600' },
  inlineInput: { fontSize: 16, fontWeight: '700', color: '#111111', paddingVertical: 10, minWidth: 120, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#F2F2F7' },
  chipActive: { backgroundColor: '#000000' },
  chipText: { fontSize: 13, fontWeight: '700', color: '#6B6B72' },
  chipTextActive: { color: '#FFFFFF' },
  moreRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    paddingVertical: 6,
  },
  moreText: { fontSize: 14, fontWeight: '700', color: '#6B6B72' },
  saveBtn: { backgroundColor: '#000000', borderRadius: 999, paddingVertical: 17, alignItems: 'center', marginTop: 4 },
  saveBtnText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  deleteRow: { alignItems: 'center', paddingVertical: 14 },
  deleteText: { fontSize: 15, fontWeight: '600', color: '#FF3B30' },
});
