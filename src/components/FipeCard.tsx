import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme, formatBRL } from '../theme';
import { useResponsive } from '../hooks/useResponsive';
import { Financing, FipeInfo, Ipva, Licensing } from '../types';
import { DEFAULT_IPVA_RATE, FipeCandidate, fipeService, isFipeStale } from '../services/fipeService';
import { plateFinal, suggestedIpvaYear } from '../utils/ipvaCalendar';
import { suggestedLicensingYear } from '../utils/licensingCalendar';
import { showAlert } from '../utils/dialogs';
import { PressableScale, SheetModal, StatusPill } from './ui';
import { CountUpText } from './animations';

interface Props {
  car: Financing;
  readOnly: boolean;
  ipvas: Ipva[];
  licensings: Licensing[];
  /** Opens the IPVA create form prefilled with the estimate (editable). */
  onCreateIpva: (year: number, estimatedTotal: number) => void;
  /** Opens the licenciamento create form prefilled with the estimate. */
  onCreateLicensing: (year: number, estimatedAmount: number) => void;
}

/**
 * "Valor FIPE" card in Gastos, with the explicit forecast for the
 * next IPVA/licenciamento years that have nothing registered yet.
 *
 * Hard rules:
 * - A registered IPVA/licenciamento year is NEVER shown as, or
 *   replaced by, an estimate — estimates exist only for years with
 *   no record (e.g. IPVA 2027 registered real => estimate is 2028).
 * - Every estimated value carries a visible "Estimado" pill and the
 *   math behind it; estimates never enter any realized total.
 * - Tapping an estimate opens the normal create form prefilled with
 *   the estimated value, fully editable before saving; once saved
 *   it is a regular registered record with no estimate label.
 * - Shared read-only viewers can see the FIPE value and the
 *   estimates, but cannot pick a version, change the rate or create.
 */
export const FipeCard: React.FC<Props> = ({
  car, readOnly, ipvas, licensings, onCreateIpva, onCreateLicensing,
}) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { contentStyle } = useResponsive();

  const [fipe, setFipe] = useState<FipeInfo | null>(car.fipe);
  const [rate, setRate] = useState<number>(car.ipvaRate ?? DEFAULT_IPVA_RATE);
  const [rateText, setRateText] = useState<string>(
    String(car.ipvaRate ?? DEFAULT_IPVA_RATE).replace('.', ','),
  );
  const [dbMissing, setDbMissing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [candidates, setCandidates] = useState<FipeCandidate[] | null>(null);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const refreshedFor = useRef<string | null>(null);

  // Initial state: car row first (synced), local cache as fallback
  // while migration 017 has not run on this account.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (car.fipe) {
        setFipe(car.fipe);
        if (car.ipvaRate != null) {
          setRate(car.ipvaRate);
          setRateText(String(car.ipvaRate).replace('.', ','));
        }
        return;
      }
      const local = await fipeService.loadLocal(car.id);
      if (cancelled) return;
      if (local.fipe) setFipe(local.fipe);
      if (local.ipvaRate != null) {
        setRate(local.ipvaRate);
        setRateText(String(local.ipvaRate).replace('.', ','));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [car.id]);

  const persist = useCallback(async (nextFipe: FipeInfo | null, nextRate: number) => {
    await fipeService.saveLocal(car.id, { fipe: nextFipe, ipvaRate: nextRate });
    if (readOnly) return;
    try {
      const result = await fipeService.saveToCar(car.id, nextFipe, nextRate);
      setDbMissing(result === 'missing');
    } catch {
      // Local copy already saved; syncing is retried on next change.
    }
  }, [car.id, readOnly]);

  // Refresh the table value at most when the reference month moved.
  useEffect(() => {
    if (!fipe || !isFipeStale(fipe)) return;
    const key = `${fipe.brandCode}/${fipe.modelCode}/${fipe.yearCode}/${fipe.referenceMonth}`;
    if (refreshedFor.current === key) return;
    refreshedFor.current = key;
    let cancelled = false;
    fipeService.fetchValue(fipe)
      .then(fresh => {
        if (cancelled) return;
        setFipe(fresh);
        persist(fresh, rate);
      })
      .catch(() => {
        // Offline/API down: keep showing the last cached value with
        // its own reference month, exactly as labelled.
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fipe]);

  const openPicker = async () => {
    if (readOnly) return;
    setPickerOpen(true);
    if (candidates != null || loadingCandidates) return;
    setLoadingCandidates(true);
    setCandidatesError(null);
    try {
      const list = await fipeService.findCandidates(car);
      setCandidates(list);
      if (list.length === 0) {
        setCandidatesError(car.year
          ? 'Não achei versões FIPE para a marca, modelo e ano cadastrados deste carro.'
          : 'Cadastre o ano do carro para eu buscar as versões na tabela FIPE.');
      }
    } catch {
      setCandidatesError('Não consegui falar com a tabela FIPE agora. Tente de novo em instantes.');
    } finally {
      setLoadingCandidates(false);
    }
  };

  const choose = async (candidate: FipeCandidate) => {
    const { score: _score, ...info } = candidate;
    setFipe(info);
    setPickerOpen(false);
    await persist(info, rate);
  };

  const commitRate = async () => {
    const parsed = parseFloat(rateText.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 30) {
      setRateText(String(rate).replace('.', ','));
      showAlert('Alíquota inválida', 'Informe a alíquota do IPVA em %, por exemplo 4.');
      return;
    }
    setRate(parsed);
    await persist(fipe, parsed);
  };

  // Next year with NOTHING registered — a registered year (real
  // value) is never estimated over, recalculated or replaced.
  const ipvaEstimateYear = useMemo(() => {
    let year = suggestedIpvaYear();
    const registered = new Set(ipvas.map(i => i.year));
    while (registered.has(year)) year += 1;
    return year;
  }, [ipvas]);
  // The estimate recalculates live while the rate is being edited;
  // the typed value is persisted when the field loses focus.
  const typedRate = parseFloat(rateText.replace(',', '.'));
  const effectiveRate = Number.isFinite(typedRate) && typedRate > 0 && typedRate <= 30
    ? typedRate
    : rate;
  const ipvaEstimate = fipe?.value != null ? (fipe.value * effectiveRate) / 100 : null;

  const licensingEstimate = useMemo(() => {
    if (licensings.length === 0) return null;
    let year = suggestedLicensingYear(plateFinal(car.licensePlate));
    const registered = new Set(licensings.map(l => l.year));
    while (registered.has(year)) year += 1;
    const last = [...licensings].sort((a, b) => b.year - a.year)[0];
    return { year, amount: last.paidAmount ?? last.amount, baseYear: last.year };
  }, [licensings, car.licensePlate]);

  const rateLabel = `${String(effectiveRate).replace('.', ',')}%`;

  // Plate lookup (Parallelum) brings brand/model/year plus FIPE
  // price candidates: they only highlight the likely versions in
  // the picker below (by FIPE code, then token overlap with the
  // looked-up model), and the owner always confirms. A chosen
  // version is NEVER replaced automatically.
  const plateVehicle = car.plateLookup?.vehicle ?? null;
  const plateTokens = useMemo(() => {
    const text = `${plateVehicle?.model ?? ''} ${plateVehicle?.version ?? ''}`
      .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return [...new Set(text.split(/[^a-z0-9]+/).filter(t => t.length >= 2))];
  }, [plateVehicle?.model, plateVehicle?.version]);
  const plateScore = (name: string): number => {
    const normalized = name.toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return plateTokens.filter(t => normalized.includes(t)).length;
  };
  const plateFipeCodes = useMemo(
    () => new Set((car.plateLookup?.fipePrices ?? [])
      .map(f => f.codeFipe).filter(Boolean) as string[]),
    [car.plateLookup?.fipePrices],
  );
  const orderedCandidates = useMemo(() => {
    if (!candidates) return candidates;
    return [...candidates].sort((a, b) =>
      Number(b.fipeCode != null && plateFipeCodes.has(b.fipeCode))
        - Number(a.fipeCode != null && plateFipeCodes.has(a.fipeCode))
      || plateScore(b.modelName) - plateScore(a.modelName)
      || b.score - a.score);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates, plateTokens, plateFipeCodes]);
  const bestPlateScore = orderedCandidates?.length
    ? plateScore(orderedCandidates[0].modelName)
    : 0;

  return (
    <>
      <View style={styles.card}>
        <View style={styles.header}>
          <Ionicons name="pricetag-outline" size={22} color={theme.text} />
          <Text style={styles.title} numberOfLines={1}>Valor FIPE</Text>
          {fipe && !readOnly && (
            <PressableScale
              onPress={openPicker}
              style={styles.changeBtn}
              accessibilityLabel="Trocar versão na FIPE"
            >
              <Text style={styles.changeBtnText}>Trocar versão</Text>
            </PressableScale>
          )}
        </View>

        {!fipe ? (
          <>
            <Text style={styles.sub}>
              Escolha a versão deste carro na tabela FIPE para ver o valor de
              referência e a previsão do próximo IPVA.
            </Text>
            {plateVehicle?.model && (
              <Text style={styles.caption}>
                Pela placa: {[plateVehicle.brand, plateVehicle.model]
                  .filter(Boolean).join(' ')}
                {plateVehicle.modelYear ?? plateVehicle.year
                  ? ` ${plateVehicle.modelYear ?? plateVehicle.year}` : ''}
                {' '}— as versões mais parecidas vêm destacadas ao escolher,
                e você confirma qual é a do seu carro.
              </Text>
            )}
            {!readOnly && (
              <PressableScale
                onPress={openPicker}
                style={styles.primaryBtn}
                accessibilityLabel="Escolher versão na FIPE"
              >
                <Text style={styles.primaryBtnText}>Escolher versão na FIPE</Text>
              </PressableScale>
            )}
          </>
        ) : (
          <>
            {fipe.value != null && (
              <CountUpText style={styles.value} value={fipe.value} format={formatBRL} />
            )}
            <Text style={styles.sub}>
              {[fipe.brandName, fipe.modelName].filter(Boolean).join(' ')}
              {fipe.modelYear ? ` · ${fipe.modelYear}` : ''}
              {fipe.fuel ? ` · ${fipe.fuel}` : ''}
            </Text>
            <Text style={styles.caption}>
              Tabela FIPE{fipe.referenceMonth ? ` · ${fipe.referenceMonth}` : ''}
              {fipe.fipeCode ? ` · código ${fipe.fipeCode}` : ''}
            </Text>
          </>
        )}

        {(ipvaEstimate != null || licensingEstimate != null) && (
          <>
            <View style={styles.sep} />
            <Text style={styles.forecastTitle}>PREVISÃO</Text>

            {ipvaEstimate != null && fipe?.value != null && (
              <PressableScale
                onPress={() => { if (!readOnly) onCreateIpva(ipvaEstimateYear, ipvaEstimate); }}
                disabled={readOnly}
                style={styles.estimateRow}
                accessibilityLabel={`IPVA ${ipvaEstimateYear} estimado`}
              >
                <View style={styles.estimateMain}>
                  <View style={styles.estimateTitleRow}>
                    <Text style={styles.estimateTitle} numberOfLines={1}>
                      IPVA {ipvaEstimateYear}
                    </Text>
                    <StatusPill label="Estimado" tone="warning" />
                  </View>
                  <Text style={styles.caption} numberOfLines={2}>
                    {rateLabel} de {formatBRL(fipe.value)} (FIPE
                    {fipe.referenceMonth ? ` de ${fipe.referenceMonth}` : ''})
                    {!readOnly ? ' · toque para cadastrar e alterar o valor' : ''}
                  </Text>
                </View>
                <Text style={styles.estimateValue}>{formatBRL(ipvaEstimate)}</Text>
                {!readOnly && (
                  <Ionicons name="chevron-forward" size={15} color={theme.textTertiary} />
                )}
              </PressableScale>
            )}

            {licensingEstimate != null && (
              <PressableScale
                onPress={() => {
                  if (!readOnly) onCreateLicensing(licensingEstimate.year, licensingEstimate.amount);
                }}
                disabled={readOnly}
                style={styles.estimateRow}
                accessibilityLabel={`Licenciamento ${licensingEstimate.year} estimado`}
              >
                <View style={styles.estimateMain}>
                  <View style={styles.estimateTitleRow}>
                    <Text style={styles.estimateTitle} numberOfLines={1}>
                      Licenciamento {licensingEstimate.year}
                    </Text>
                    <StatusPill label="Estimado" tone="warning" />
                  </View>
                  <Text style={styles.caption} numberOfLines={2}>
                    Mesmo valor do licenciamento {licensingEstimate.baseYear} cadastrado
                    {!readOnly ? ' · toque para cadastrar e alterar o valor' : ''}
                  </Text>
                </View>
                <Text style={styles.estimateValue}>{formatBRL(licensingEstimate.amount)}</Text>
                {!readOnly && (
                  <Ionicons name="chevron-forward" size={15} color={theme.textTertiary} />
                )}
              </PressableScale>
            )}

            {!readOnly && fipe != null && (
              <View style={styles.rateRow}>
                <Text style={styles.rateLabel}>Alíquota do IPVA estimado</Text>
                <View style={styles.rateInputWrap}>
                  <TextInput
                    style={styles.rateInput}
                    value={rateText}
                    onChangeText={t => setRateText(t.replace(/[^0-9,.]/g, '').slice(0, 5))}
                    onEndEditing={commitRate}
                    keyboardType="decimal-pad"
                    selectTextOnFocus
                    accessibilityLabel="Alíquota do IPVA em por cento"
                  />
                  <Text style={styles.rateSuffix}>%</Text>
                </View>
              </View>
            )}
            <Text style={styles.caption}>
              Valores estimados são só previsão: não entram no gasto realizado,
              no acumulado nem no gráfico.
            </Text>
          </>
        )}

        {dbMissing && (
          <Text style={styles.caption}>
            Falta ativar no banco: rode a migração 017_fipe.sql no Supabase uma vez
            só para a versão FIPE sincronizar entre aparelhos — por enquanto ela
            fica salva neste aparelho.
          </Text>
        )}
      </View>

      <SheetModal visible={pickerOpen} onClose={() => setPickerOpen(false)}>
        <View style={[styles.sheet, { backgroundColor: theme.bg }]}>
          <View style={styles.handle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle} numberOfLines={1}>Versão na FIPE</Text>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setPickerOpen(false)}
              style={styles.closeBtn}
              accessibilityLabel="Fechar"
            >
              <Ionicons name="close" size={20} color={theme.text} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={[styles.sheetBody, contentStyle]}>
            <Text style={styles.caption}>
              Versões da tabela FIPE para {[car.brand, car.model].filter(Boolean).join(' ') || car.carName}
              {car.year ? ` ${car.year}` : ''}. A EX automática vem destacada —
              confirme qual é a do seu carro.
            </Text>
            {loadingCandidates ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator color={theme.text} />
                <Text style={styles.sub}>Buscando na tabela FIPE…</Text>
              </View>
            ) : candidatesError ? (
              <Text style={styles.sub}>{candidatesError}</Text>
            ) : (
              (orderedCandidates ?? []).map((candidate, index) => {
                const selected = fipe != null
                  && candidate.modelCode === fipe.modelCode
                  && candidate.yearCode === fipe.yearCode;
                return (
                  <PressableScale
                    key={`${candidate.modelCode}/${candidate.yearCode}`}
                    onPress={() => choose(candidate)}
                    style={[styles.candidate, selected ? styles.candidateSelected : {}]}
                    accessibilityLabel={`Escolher ${candidate.modelName}`}
                  >
                    <View style={styles.estimateMain}>
                      <View style={styles.estimateTitleRow}>
                        <Text style={styles.candidateName} numberOfLines={2}>
                          {candidate.modelName}
                        </Text>
                        {(candidate.fipeCode != null && plateFipeCodes.has(candidate.fipeCode))
                          || (plateTokens.length > 0 && bestPlateScore > 0
                            && plateScore(candidate.modelName) === bestPlateScore) ? (
                            <StatusPill label="Pela placa · confirmar" tone="warning" />
                          ) : index === 0 && candidate.score >= 4 ? (
                            <StatusPill label="EX · provável" tone="warning" />
                          ) : null}
                        {selected && <StatusPill label="Atual" tone="success" />}
                      </View>
                      <Text style={styles.caption}>
                        {candidate.modelYear ?? car.year}
                        {candidate.fuel ? ` · ${candidate.fuel}` : ''}
                        {candidate.fipeCode ? ` · código ${candidate.fipeCode}` : ''}
                        {candidate.referenceMonth ? ` · FIPE de ${candidate.referenceMonth}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.estimateValue}>
                      {candidate.value != null ? formatBRL(candidate.value) : '—'}
                    </Text>
                  </PressableScale>
                );
              })
            )}
          </ScrollView>
        </View>
      </SheetModal>
    </>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 12, backgroundColor: theme.card, borderRadius: 24, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '800', color: theme.text },
  changeBtn: {
    flexShrink: 0, backgroundColor: theme.cardElevated, borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 7,
  },
  changeBtnText: { fontSize: 13, fontWeight: '700', color: theme.text },
  value: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, color: theme.text, marginTop: 10 },
  sub: { fontSize: 13, lineHeight: 18, color: theme.textSecondary, marginTop: 8 },
  caption: { fontSize: 12, lineHeight: 17, color: theme.textSecondary, marginTop: 4 },
  primaryBtn: {
    backgroundColor: theme.primary, borderRadius: 999, paddingVertical: 14,
    alignItems: 'center', marginTop: 14,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '800', color: theme.onPrimary },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginVertical: 14 },
  forecastTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, color: theme.textSecondary },
  estimateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  estimateMain: { flex: 1, minWidth: 0, gap: 2 },
  estimateTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  estimateTitle: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: theme.text },
  estimateValue: { flexShrink: 0, fontSize: 16, fontWeight: '800', color: theme.text },
  rateRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, paddingVertical: 8,
  },
  rateLabel: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '600', color: theme.textSecondary },
  rateInputWrap: {
    flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: theme.cardElevated, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  rateInput: { fontSize: 15, fontWeight: '700', color: theme.text, minWidth: 36, textAlign: 'right', padding: 0 },
  rateSuffix: { fontSize: 15, fontWeight: '700', color: theme.textSecondary },
  sheet: { flex: 1 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: theme.separator, marginTop: 10 },
  sheetHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6, gap: 12,
  },
  sheetTitle: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, color: theme.text },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: theme.card,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  sheetBody: { padding: 16, gap: 10, paddingBottom: 40 },
  loadingWrap: { alignItems: 'center', gap: 12, paddingVertical: 32 },
  candidate: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: theme.card, borderRadius: 20, padding: 16,
  },
  candidateSelected: { borderWidth: 1.5, borderColor: theme.success },
  candidateName: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: theme.text },
});
