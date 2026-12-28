import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Theme, formatBRL } from '../theme';
import { PlateLookup as PlateLookupResult } from '../types';
import { isValidPlate, normalizePlate, plateService } from '../services/plateService';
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
  /** True when migration 018 has not run yet (result cannot be cached). */
  cacheMissing?: boolean;
  /** Receives every successful lookup so the parent can cache it on save. */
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
 * "Buscar pela placa" button + result panel for the car form.
 *
 * Safety rules:
 * - Runs only on tap (each lookup costs R$ 0,10); opening the form
 *   never searches. A lookup already saved with the car is shown
 *   from cache, with no new query.
 * - Fills the form but never saves: the owner reviews and saves.
 * - A field already typed with a different value is never
 *   overwritten silently — the panel shows current vs. plate
 *   values and the owner picks "Aplicar dados da placa" or
 *   "Manter os meus". Empty fields are filled right away.
 * - The FIPE suggestion is reported to the parent to cache; it
 *   only highlights a version in the FIPE picker later, and a
 *   'probable' match is labelled as needing confirmation.
 */
export const PlateLookup: React.FC<Props> = ({
  plate, fields, savedLookup, cacheMissing, onResult, onApply,
}) => {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<PlateLookupResult | null>(null);
  const [pending, setPending] = useState<Partial<PlateFormFields> | null>(null);
  const [applied, setApplied] = useState(false);

  const plateValid = isValidPlate(plate);
  const savedMatchesPlate = savedLookup != null
    && savedLookup.plate === normalizePlate(plate);
  // A result only shows while the plate field still holds the
  // plate it was looked up for.
  const shown = result?.plate === normalizePlate(plate)
    ? result
    : savedMatchesPlate ? savedLookup : null;

  const search = async () => {
    if (searching) return;
    if (!plateValid) {
      showAlert(
        'Placa inválida',
        'Digite a placa no formato ABC1D23 (Mercosul) ou ABC1234 (antigo) para buscar.',
      );
      return;
    }
    setSearching(true);
    setPending(null);
    setApplied(false);
    try {
      const found = await plateService.lookup(plate);
      setResult(found);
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
      } else {
        setApplied(true);
      }
    } catch (e: any) {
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
        disabled={searching}
        style={[styles.button, searching ? { opacity: 0.6 } : {}]}
        accessibilityLabel="Buscar pela placa"
      >
        {searching ? (
          <ActivityIndicator color={theme.text} size="small" />
        ) : (
          <Ionicons name="search-outline" size={17} color={theme.text} />
        )}
        <Text style={styles.buttonText}>
          {searching ? 'Buscando…' : 'Buscar pela placa'}
        </Text>
      </PressableScale>
      <Text style={styles.hint}>
        Preenche marca, modelo, ano e cor a partir da placa. Você confere
        antes de salvar.
      </Text>

      {shown != null && (
        <View style={styles.panel}>
          <View style={styles.panelTitleRow}>
            <Text style={styles.panelTitle} numberOfLines={1}>
              {result ? 'Dados da placa' : 'Dados da placa salvos'}
            </Text>
            {shown.fipe?.level === 'probable' && (
              <StatusPill label="FIPE provável · confirmar" tone="warning" />
            )}
            {shown.fipe?.level === 'exact' && (
              <StatusPill label="FIPE exata" tone="success" />
            )}
          </View>
          <Text style={styles.panelText}>{summaryLine(shown)}</Text>
          {shown.fipe?.name && (
            <Text style={styles.panelText}>
              Versão FIPE sugerida: {shown.fipe.name}
              {shown.fipe.code ? ` · código ${shown.fipe.code}` : ''}
              {shown.fipe.price != null ? ` · ${formatBRL(shown.fipe.price)}` : ''}
              {shown.fipe.level === 'probable'
                ? ' — ligação provável, confirme a versão no card FIPE em Gastos.'
                : ' — ela vem destacada no card FIPE em Gastos para você confirmar.'}
            </Text>
          )}
          {applied && result != null && (
            <Text style={styles.panelText}>
              Campos preenchidos — confira e toque em salvar.
            </Text>
          )}
          {cacheMissing && (
            <Text style={styles.panelText}>
              Falta ativar no banco: rode a migração 018_placa.sql no Supabase
              uma vez só para os dados da placa ficarem salvos com o carro.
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
