import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme } from '../theme';
import { PlateLookup as PlateLookupResult } from '../types';
import {
  PlateLookupError, formatPlateDate, isValidPlate, normalizePlate, plateService,
} from '../services/plateService';
import { showAlert } from '../utils/dialogs';
import { PressableScale, StatusPill } from './ui';

/** Form fields the plate lookup can fill (all stay editable). */
export interface PlateFormFields {
  carName: string;
  brand: string;
  model: string;
  year: string;
  color: string;
}

interface Props {
  /** Current plate field text (any format). */
  plate: string;
  /** Existing car id when editing: lookup result is saved to its row at once. */
  carId?: string | null;
  /** Current form values, to detect conflicts before overwriting. */
  fields: PlateFormFields;
  /** Lookup already saved with the car, shown without a new query. */
  savedLookup?: PlateLookupResult | null;
  /** Receives every lookup result so the parent can cache it on save. */
  onResult: (result: PlateLookupResult) => void;
  /** Applies the looked-up values to the form (never saves by itself). */
  onApply: (fields: Partial<PlateFormFields>) => void;
}

const FIELD_LABELS: Record<keyof PlateFormFields, string> = {
  carName: 'Nome',
  brand: 'Marca',
  model: 'Modelo',
  year: 'Ano',
  color: 'Cor',
};

/** "VOLKSWAGEN" -> "Volkswagen"; mixed-case text is left as returned. */
function tidyCase(text: string | null): string {
  if (!text) return '';
  const t = text.trim();
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
}

const normalize = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Values proposed by a lookup, keyed like the form fields. */
function proposedFields(result: PlateLookupResult): Partial<PlateFormFields> {
  const v = result.vehicle;
  const brand = tidyCase(v.brand);
  const modelParts = [tidyCase(v.model), tidyCase(v.version)]
    .filter(Boolean)
    .filter((part, i, arr) => i === 0 || !normalize(arr[0]).includes(normalize(part)));
  const model = modelParts.join(' ');
  const year = v.modelYear ?? v.year;
  const proposed: Partial<PlateFormFields> = {};
  if (brand) proposed.brand = brand;
  if (model) proposed.model = model;
  if (year) proposed.year = String(year);
  if (v.color) proposed.color = tidyCase(v.color);
  const name = [brand, tidyCase(v.model)].filter(Boolean).join(' ');
  if (name) proposed.carName = name;
  return proposed;
}

function summaryLine(result: PlateLookupResult): string {
  const v = result.vehicle;
  const parts = [
    [tidyCase(v.brand), tidyCase(v.model), tidyCase(v.version)].filter(Boolean).join(' '),
    v.modelYear ?? v.year,
    tidyCase(v.color),
    tidyCase(v.fuel),
    [tidyCase(v.city), v.state].filter(Boolean).join('/'),
  ].filter(Boolean);
  return parts.join(' · ');
}

/**
 * "Buscar pela placa" button + result/quota panel for the car form.
 *
 * One lookup per plate, ever (owner's rule), plus the monthly
 * quota (Parallelum, 5 plate lookups/month, no account or key;
 * quota counted by the device's IP):
 * - A plate already in the database shows the saved info (with
 *   the lookup date) and applies it with NO API call and no
 *   "search again" — the service enforces the same lock.
 * - A successful lookup is saved to the database immediately,
 *   before the car form is saved. If that write fails, the
 *   result stays in memory, the panel says it is not saved yet
 *   and "Tentar salvar de novo" retries only the write; the
 *   same plate cannot be queried again in this session.
 * - A new plate while the month's quota is used shows the day
 *   it frees up and the button stays disabled.
 * - The lookup runs only on tap and fills the form; applying
 *   values to the form never saves the car by itself.
 * - A field already typed with a different value is never
 *   overwritten silently — the panel shows current vs. plate
 *   values and the owner picks "Aplicar dados da placa" or
 *   "Manter os meus". Empty fields are filled right away.
 */
export const PlateLookup: React.FC<Props> = ({
  plate, carId, fields, savedLookup, onResult, onApply,
}) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<PlateLookupResult | null>(null);
  const [pending, setPending] = useState<Partial<PlateFormFields> | null>(null);
  const [applied, setApplied] = useState(false);
  const [cached, setCached] = useState<PlateLookupResult | null>(null);
  const [nextAvailableAt, setNextAvailableAt] = useState<number | null>(null);
  const [quotaRemaining, setQuotaRemaining] = useState<number | null>(null);
  const [quotaLimit, setQuotaLimit] = useState<number | null>(null);
  const [cacheMissing, setCacheMissing] = useState(false);
  const [verifyFailed, setVerifyFailed] = useState(false);
  // Result consulted in this session whose database write has
  // not succeeded yet: kept in memory, never re-queried.
  const [unsavedByPlate, setUnsavedByPlate] = useState<Record<string, {
    result: PlateLookupResult;
    quotaLimit: number | null;
    quotaRemaining: number | null;
  }>>({});
  const [savingRetry, setSavingRetry] = useState(false);
  const searchingRef = useRef(false);

  const normalizedPlate = normalizePlate(plate);
  const plateValid = isValidPlate(plate);
  const savedMatchesPlate = savedLookup != null
    && savedLookup.plate === normalizedPlate;
  const cachedForPlate = cached?.plate === normalizedPlate
    ? cached
    : savedMatchesPlate ? savedLookup : null;
  const unsavedForPlate = unsavedByPlate[normalizedPlate]?.result ?? null;
  // The consulted result stays on screen, identified by its own
  // plate, even if the plate field is edited afterwards.
  const shown = result ?? cachedForPlate;
  const shownMatchesPlate = shown?.plate === normalizedPlate;
  const quotaUsed = cachedForPlate == null
    && unsavedForPlate == null
    && nextAvailableAt != null
    && nextAvailableAt > Date.now();

  // Read cache/quota state (our tables only, no API call)
  // whenever a complete plate is typed.
  useEffect(() => {
    if (!plateValid) {
      setCached(null);
      return;
    }
    let cancelled = false;
    plateService.getState(normalizedPlate)
      .then(state => {
        if (cancelled) return;
        setCached(state.cached);
        setNextAvailableAt(state.nextAvailableAt);
        setQuotaRemaining(state.quotaRemaining);
        setQuotaLimit(state.quotaLimit);
        setCacheMissing(state.cacheMissing);
        setVerifyFailed(state.verifyFailed);
      })
      .catch(() => null);
    return () => { cancelled = true; };
  }, [normalizedPlate, plateValid]);

  const applyResult = (found: PlateLookupResult) => {
    onResult(found);
    const proposed = proposedFields(found);
    const conflicts: Partial<PlateFormFields> = {};
    const fillNow: Partial<PlateFormFields> = {};
    (Object.keys(proposed) as (keyof PlateFormFields)[]).forEach(key => {
      const current = fields[key].trim();
      const next = proposed[key] ?? '';
      if (!current) fillNow[key] = next;
      else if (normalize(current) !== normalize(next)) conflicts[key] = next;
    });
    if (Object.keys(fillNow).length > 0) onApply(fillNow);
    if (Object.keys(conflicts).length > 0) {
      setPending(conflicts);
      setApplied(false);
    } else {
      setPending(null);
      setApplied(true);
    }
  };

  const search = async () => {
    // One call at a time: double taps never spend two lookups.
    if (searchingRef.current || searching || quotaUsed) return;
    if (!plateValid) {
      showAlert(
        'Placa inválida',
        'Digite a placa no formato ABC1D23 (Mercosul) ou ABC1234 (antigo) para buscar.',
      );
      return;
    }
    // Already consulted and saved: apply the saved info, no API call.
    if (cachedForPlate) {
      setResult(cachedForPlate);
      applyResult(cachedForPlate);
      return;
    }
    // Consulted in this session but not saved yet: apply from
    // memory; never query the same plate again.
    if (unsavedForPlate) {
      setResult(unsavedForPlate);
      applyResult(unsavedForPlate);
      return;
    }
    if (verifyFailed) {
      showAlert(
        'Busca pela placa',
        'Não consegui conferir no banco se essa placa já foi consultada, '
        + 'então não busquei de novo para não gastar outra consulta. '
        + 'Confira a conexão e tente outra vez.',
      );
      return;
    }
    searchingRef.current = true;
    setSearching(true);
    setPending(null);
    setApplied(false);
    try {
      const outcome = await plateService.lookup(plate, { carId, savedLookup });
      setResult(outcome.result);
      setCacheMissing(outcome.cacheMissing);
      if (outcome.quotaLimit != null) setQuotaLimit(outcome.quotaLimit);
      if (outcome.quotaRemaining != null) {
        setQuotaRemaining(outcome.quotaRemaining);
      }
      if (outcome.nextAvailableAt != null) {
        setNextAvailableAt(outcome.nextAvailableAt);
      }
      if (outcome.saved) {
        setCached(outcome.result);
        setUnsavedByPlate(prev => {
          const next = { ...prev };
          delete next[outcome.result.plate];
          return next;
        });
      } else {
        // Lookup succeeded but the database write did not: keep
        // the result in memory and block any new query for it.
        setUnsavedByPlate(prev => ({
          ...prev,
          [outcome.result.plate]: {
            result: outcome.result,
            quotaLimit: outcome.quotaLimit,
            quotaRemaining: outcome.quotaRemaining,
          },
        }));
      }
      applyResult(outcome.result);
    } catch (e: any) {
      if (e instanceof PlateLookupError && e.code === 'QUOTA_EXHAUSTED') {
        setNextAvailableAt(e.nextAvailableAt);
        setQuotaRemaining(0);
      }
      showAlert('Busca pela placa', e?.message ?? 'Não consegui buscar agora. Tente de novo.');
    } finally {
      searchingRef.current = false;
      setSearching(false);
    }
  };

  /** Retries ONLY the database write — never the plate query. */
  const retrySave = async () => {
    const entry = shown ? unsavedByPlate[shown.plate] : undefined;
    if (!entry || savingRetry) return;
    setSavingRetry(true);
    try {
      const outcome = await plateService.saveLookup(entry.result, {
        limit: entry.quotaLimit,
        remaining: entry.quotaRemaining,
      }, carId);
      setCacheMissing(outcome.cacheMissing);
      if (outcome.saved) {
        setCached(entry.result);
        setUnsavedByPlate(prev => {
          const next = { ...prev };
          delete next[entry.result.plate];
          return next;
        });
      } else {
        showAlert(
          'Salvar dados da placa',
          'Ainda não consegui salvar no banco. Os dados continuam aqui na '
          + 'tela e a placa não será consultada de novo; tente salvar '
          + 'outra vez em instantes.',
        );
      }
    } finally {
      setSavingRetry(false);
    }
  };

  const applyPending = () => {
    if (pending) onApply(pending);
    setPending(null);
    setApplied(true);
  };

  return (
    <View style={styles.wrap}>
      <PressableScale
        onPress={search}
        disabled={searching || quotaUsed}
        style={[styles.button, searching || quotaUsed ? { opacity: 0.55 } : {}]}
        accessibilityLabel="Buscar pela placa"
      >
        {searching ? (
          <ActivityIndicator color={theme.text} size="small" />
        ) : (
          <Ionicons name="search-outline" size={17} color={theme.text} />
        )}
        <Text style={styles.buttonText}>
          {searching
            ? 'Buscando…'
            : cachedForPlate || unsavedForPlate
              ? 'Usar dados salvos da placa'
              : 'Buscar pela placa'}
        </Text>
      </PressableScale>
      <Text style={styles.hint}>
        Preenche marca, modelo, ano e cor a partir da placa. Cada placa é
        consultada uma única vez e os dados ficam salvos no banco. Sem
        cadastro: 5 consultas de placa por mês
        {quotaRemaining != null
          ? ` — restam ${quotaRemaining}${quotaLimit != null ? ` de ${quotaLimit}` : ''} neste mês`
          : ''}
        .
      </Text>

      {quotaUsed && nextAvailableAt != null && (
        <View style={styles.panel}>
          <View style={styles.panelTitleRow}>
            <Text style={styles.panelTitle} numberOfLines={1}>
              Cota do mês esgotada
            </Text>
            <StatusPill label="Cota do mês usada" tone="warning" />
          </View>
          <Text style={styles.panelText}>
            A cota de consultas de placa deste mês acabou. Ela libera de
            novo em {formatPlateDate(nextAvailableAt)}. Se esta placa já foi
            consultada antes, os dados salvos aparecem aqui sem gastar
            consulta.
          </Text>
        </View>
      )}

      {shown != null && (
        <View style={styles.panel}>
          <View style={styles.panelTitleRow}>
            <Text style={styles.panelTitle} numberOfLines={1}>
              {`Dados da placa ${shown.plate}`}
            </Text>
            {shown.fipePrices.length > 0 && (
              <StatusPill label="FIPE sugerida · confirmar" tone="warning" />
            )}
          </View>
          <Text style={styles.panelText}>{summaryLine(shown)}</Text>
          <Text style={styles.panelText}>
            {unsavedByPlate[shown.plate] != null
              ? `Consultada em ${formatPlateDate(shown.lookedUpAt)} — dados ainda não salvos no banco.`
              : `Já consultada em ${formatPlateDate(shown.lookedUpAt)} — dados salvos, sem nova busca.`}
            {!shownMatchesPlate
              ? ' A placa do formulário foi alterada; buscar de novo consulta a nova placa.'
              : ''}
            {shown.fipePrices.length > 0
              ? ` Versão FIPE sugerida: ${shown.fipePrices[0].model ?? ''}`
                + `${shown.fipePrices[0].price ? ` · ${shown.fipePrices[0].price}` : ''}`
                + ' — confirme no card FIPE em Gastos.'
              : ' A versão na tabela FIPE você confirma no card FIPE em Gastos.'}
          </Text>
          {applied && (
            <Text style={styles.panelText}>
              Campos preenchidos — confira e toque em salvar.
            </Text>
          )}
          {unsavedByPlate[shown.plate] != null && (
            <>
              <Text style={styles.panelText}>
                {cacheMissing
                  ? 'Falta ativar no banco: rode a migração 018_placa.sql no '
                    + 'Supabase uma vez só e depois toque em tentar salvar de '
                    + 'novo. A placa não será consultada outra vez.'
                  : 'A consulta deu certo, mas a gravação no banco falhou. '
                    + 'Os dados estão guardados nesta tela e a placa não será '
                    + 'consultada outra vez.'}
              </Text>
              <View style={styles.actionsRow}>
                <PressableScale
                  onPress={retrySave}
                  disabled={savingRetry}
                  style={[styles.applyBtn, savingRetry ? { opacity: 0.55 } : {}]}
                >
                  <Text style={styles.applyBtnText}>
                    {savingRetry ? 'Salvando…' : 'Tentar salvar de novo'}
                  </Text>
                </PressableScale>
              </View>
            </>
          )}

          {pending != null && shownMatchesPlate && (
            <>
              <Text style={styles.panelText}>
                Alguns campos já estavam preenchidos com valores diferentes:
              </Text>
              {(Object.keys(pending) as (keyof PlateFormFields)[]).map(key => (
                <Text key={key} style={styles.conflictLine}>
                  {FIELD_LABELS[key]}: “{fields[key]}” → “{pending[key]}”
                </Text>
              ))}
              <View style={styles.actionsRow}>
                <PressableScale onPress={applyPending} style={styles.applyBtn}>
                  <Text style={styles.applyBtnText}>Aplicar dados da placa</Text>
                </PressableScale>
                <PressableScale
                  onPress={() => setPending(null)}
                  style={styles.keepBtn}
                >
                  <Text style={styles.keepBtnText}>Manter os meus</Text>
                </PressableScale>
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
};

const makeStyles = (theme: Theme) => StyleSheet.create({
  wrap: { gap: 6 },
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: theme.cardElevated, borderRadius: 999, paddingVertical: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '800', color: theme.text },
  hint: { fontSize: 12, lineHeight: 17, color: theme.textSecondary, textAlign: 'center' },
  panel: { backgroundColor: theme.card, borderRadius: 20, padding: 16, gap: 6 },
  panelTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  panelTitle: { flexShrink: 1, minWidth: 0, fontSize: 15, fontWeight: '800', color: theme.text },
  panelText: { fontSize: 13, lineHeight: 18, color: theme.textSecondary },
  conflictLine: { fontSize: 13, lineHeight: 18, color: theme.text },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  applyBtn: {
    flex: 1, minWidth: 0, backgroundColor: theme.primary, borderRadius: 999,
    paddingVertical: 12, alignItems: 'center', paddingHorizontal: 10,
  },
  applyBtnText: { fontSize: 14, fontWeight: '800', color: theme.onPrimary, textAlign: 'center' },
  keepBtn: {
    flex: 1, minWidth: 0, backgroundColor: theme.cardElevated, borderRadius: 999,
    paddingVertical: 12, alignItems: 'center', paddingHorizontal: 10,
  },
  keepBtnText: { fontSize: 14, fontWeight: '800', color: theme.text, textAlign: 'center' },
});
