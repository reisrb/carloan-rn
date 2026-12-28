import React, { useEffect, useMemo, useState } from 'react';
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
 * Monthly-quota rules (Parallelum, 5 plate lookups/month, no
 * account or key; quota counted by the device's IP):
 * - Before trying, the panel reads our cache/quota state: a plate
 *   already consulted shows the saved info (with the lookup date)
 *   and applies it with no API call; a new plate while today's
 *   quota is used shows the day it frees up and the button stays
 *   disabled — the API is never called in vain.
 * - The lookup runs only on tap, fills the form and never saves:
 *   the owner reviews and saves.
 * - A field already typed with a different value is never
 *   overwritten silently — the panel shows current vs. plate
 *   values and the owner picks "Aplicar dados da placa" or
 *   "Manter os meus". Empty fields are filled right away.
 */
export const PlateLookup: React.FC<Props> = ({
  plate, fields, savedLookup, onResult, onApply,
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

  const normalizedPlate = normalizePlate(plate);
  const plateValid = isValidPlate(plate);
  const savedMatchesPlate = savedLookup != null
    && savedLookup.plate === normalizedPlate;
  const cachedForPlate = cached?.plate === normalizedPlate
    ? cached
    : savedMatchesPlate ? savedLookup : null;
  // A fresh result only shows while the plate field still holds
  // the plate it was looked up for.
  const shown = result?.plate === normalizedPlate ? result : cachedForPlate;
  const quotaUsed = cachedForPlate == null
    && result?.plate !== normalizedPlate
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
    if (searching || quotaUsed) return;
    if (!plateValid) {
      showAlert(
        'Placa inválida',
        'Digite a placa no formato ABC1D23 (Mercosul) ou ABC1234 (antigo) para buscar.',
      );
      return;
    }
    // Already consulted: apply the saved info, no API call.
    if (cachedForPlate) {
      setResult(cachedForPlate);
      applyResult(cachedForPlate);
      return;
    }
    setSearching(true);
    setPending(null);
    setApplied(false);
    try {
      const {
        result: found, cacheMissing: missing, nextAvailableAt: next,
        quotaLimit: limit, quotaRemaining: remaining,
      } = await plateService.lookup(plate);
      setResult(found);
      setCached(found);
      setCacheMissing(missing);
      setQuotaLimit(limit);
      setQuotaRemaining(remaining);
      if (next != null) setNextAvailableAt(next);
      applyResult(found);
    } catch (e: any) {
      if (e instanceof PlateLookupError && e.code === 'QUOTA_EXHAUSTED') {
        setNextAvailableAt(e.nextAvailableAt);
        setQuotaRemaining(0);
      }
      showAlert('Busca pela placa', e?.message ?? 'Não consegui buscar agora. Tente de novo.');
    } finally {
      setSearching(false);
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
            : cachedForPlate
              ? 'Usar dados salvos da placa'
              : 'Buscar pela placa'}
        </Text>
      </PressableScale>
      <Text style={styles.hint}>
        Preenche marca, modelo, ano e cor a partir da placa. Você confere
        antes de salvar. Sem cadastro: 5 consultas de placa por mês
        {quotaRemaining != null
          ? ` — restam ${quotaRemaining}${quotaLimit != null ? ` de ${quotaLimit}` : ''} neste mês`
          : ''}
        ; placa já consultada volta dos dados salvos.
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
              {result?.plate === normalizedPlate && !cachedForPlate
                ? 'Dados da placa'
                : 'Dados da placa salvos'}
            </Text>
            {shown.fipePrices.length > 0 && (
              <StatusPill label="FIPE sugerida · confirmar" tone="warning" />
            )}
          </View>
          <Text style={styles.panelText}>{summaryLine(shown)}</Text>
          <Text style={styles.panelText}>
            Consultado em {formatPlateDate(shown.lookedUpAt)}.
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
          {cacheMissing && (
            <Text style={styles.panelText}>
              Falta ativar no banco: rode a migração 018_placa.sql no Supabase
              uma vez só para gravar os dados e a cota do mês entre aparelhos.
            </Text>
          )}

          {pending != null && (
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
