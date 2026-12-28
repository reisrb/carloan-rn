import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { Financing, FipeInfo } from '../types';

/**
 * FIPE reference value + IPVA estimate support.
 *
 * Data comes from the free parallelum FIPE API (no key, ~500
 * requests/day unauthenticated), which looks up by brand/model/year
 * — not by plate. The owner picks the car's FIPE version once from
 * candidates matched to the registered brand/model/year; after that
 * the value is refreshed at most when the table's reference month
 * changes, and the last fetched value is cached.
 *
 * Persistence: the choice lives on the car row (migration 017) so
 * shared read-only viewers see it too. Until that migration runs,
 * saving to the database fails with a missing-column error and the
 * choice is kept in AsyncStorage on this device instead — the
 * feature keeps working, it just does not sync yet.
 *
 * The IPVA estimate derived from the FIPE value is a forecast only:
 * it is always labelled "Estimado" in the UI and never enters any
 * realized total, chart or accumulated spend. A registered IPVA
 * year is never recalculated or replaced by an estimate.
 */

const API_BASE = 'https://parallelum.com.br/fipe/api/v1/carros';
const LOCAL_PREFIX = 'carloan:fipe:';

/** Default IPVA rate for a gasoline/flex car in SP. */
export const DEFAULT_IPVA_RATE = 4;

export interface FipeCandidate extends FipeInfo {
  /** Higher = closer to the registered car (EX/Aut. versions first). */
  score: number;
}

interface LocalFipeState {
  fipe: FipeInfo | null;
  ipvaRate: number | null;
}

const normalize = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** "R$ 37.887,00" -> 37887 */
export function parseBRL(text: string): number | null {
  const cleaned = text.replace(/[^\d,]/g, '').replace(',', '.');
  const value = parseFloat(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function apiGet<T>(path: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`FIPE API ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface ApiNamed { codigo: string; nome: string }
interface ApiValue {
  Valor: string;
  Marca: string;
  Modelo: string;
  AnoModelo: number;
  Combustivel: string;
  CodigoFipe: string;
  MesReferencia: string;
}

const toFipeInfo = (
  brandCode: number, modelCode: number, yearCode: string, v: ApiValue,
): FipeInfo => ({
  brandCode,
  modelCode,
  yearCode,
  fipeCode: v.CodigoFipe ?? null,
  brandName: v.Marca ?? null,
  modelName: v.Modelo ?? '',
  modelYear: v.AnoModelo ?? null,
  fuel: v.Combustivel ?? null,
  value: parseBRL(v.Valor ?? ''),
  referenceMonth: v.MesReferencia ?? null,
  updatedAt: Date.now(),
});

/** True when the cached reference month is not the current month. */
export function isFipeStale(fipe: FipeInfo, now = new Date()): boolean {
  if (!fipe.referenceMonth) return true;
  const current = now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    .replace(' de ', ' de ');
  return normalize(fipe.referenceMonth) !== normalize(current);
}

function isMissingColumn(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return error.code === '42703' || error.code === 'PGRST204'
    || (msg.includes('column') && msg.includes('fipe'))
    || msg.includes('ipva_rate')
    || msg.includes('schema cache');
}

export const fipeService = {
  async loadLocal(financingId: string): Promise<LocalFipeState> {
    try {
      const raw = await AsyncStorage.getItem(LOCAL_PREFIX + financingId);
      if (!raw) return { fipe: null, ipvaRate: null };
      const parsed = JSON.parse(raw) as LocalFipeState;
      return { fipe: parsed.fipe ?? null, ipvaRate: parsed.ipvaRate ?? null };
    } catch {
      return { fipe: null, ipvaRate: null };
    }
  },

  async saveLocal(financingId: string, state: LocalFipeState): Promise<void> {
    try {
      await AsyncStorage.setItem(LOCAL_PREFIX + financingId, JSON.stringify(state));
    } catch {
      // Local cache is best-effort; the database copy is the source.
    }
  },

  /**
   * Persist the choice on the car row. Returns 'missing' when
   * migration 017 has not run yet (caller keeps the local copy and
   * shows the discreet setup note), 'saved' otherwise. Other errors
   * are rethrown.
   */
  async saveToCar(
    financingId: string, fipe: FipeInfo | null, ipvaRate: number | null,
  ): Promise<'saved' | 'missing'> {
    const { error } = await supabase.from('financings').update({
      fipe_brand_code: fipe?.brandCode ?? null,
      fipe_model_code: fipe?.modelCode ?? null,
      fipe_year_code: fipe?.yearCode ?? null,
      fipe_code: fipe?.fipeCode ?? null,
      fipe_brand_name: fipe?.brandName ?? null,
      fipe_model_name: fipe?.modelName ?? null,
      fipe_model_year: fipe?.modelYear ?? null,
      fipe_fuel: fipe?.fuel ?? null,
      fipe_value: fipe?.value ?? null,
      fipe_reference_month: fipe?.referenceMonth ?? null,
      fipe_updated_at: fipe?.updatedAt ?? null,
      ipva_rate: ipvaRate,
    }).eq('id', financingId);
    if (!error) return 'saved';
    if (isMissingColumn(error)) return 'missing';
    throw new Error(error.message);
  },

  /** Fresh value for an already chosen version (one request). */
  async fetchValue(fipe: FipeInfo): Promise<FipeInfo> {
    const v = await apiGet<ApiValue>(
      `/marcas/${fipe.brandCode}/modelos/${fipe.modelCode}/anos/${fipe.yearCode}`,
    );
    return toFipeInfo(fipe.brandCode, fipe.modelCode, fipe.yearCode, v);
  },

  /**
   * Candidate FIPE versions for the registered car: brand matched
   * by name, models containing the model name, restricted to the
   * car's year, each with its current table value. EX/automatic
   * versions score first so the likely version is highlighted, but
   * the owner always confirms the choice.
   */
  async findCandidates(car: Financing): Promise<FipeCandidate[]> {
    if (!car.year) return [];
    const brandToken = normalize((car.brand || car.carName || '').split(/\s+/)[0] ?? '');
    const modelToken = normalize(
      (car.model || car.carName || '').split(/\s+/).find(w => /[a-z]/i.test(w) && w.length > 2) ?? '',
    );
    if (!brandToken || !modelToken) return [];

    const brands = await apiGet<ApiNamed[]>('/marcas');
    const brand = brands.find(b => normalize(b.nome).startsWith(brandToken))
      ?? brands.find(b => normalize(b.nome).includes(brandToken));
    if (!brand) return [];
    const brandCode = parseInt(brand.codigo, 10);

    const { modelos } = await apiGet<{ modelos: ApiNamed[] }>(`/marcas/${brandCode}/modelos`);
    const matching = modelos
      .filter(m => normalize(m.nome).includes(modelToken))
      .slice(0, 14);

    const carText = normalize(`${car.carName} ${car.model ?? ''}`);
    const candidates: FipeCandidate[] = [];
    for (const model of matching) {
      if (candidates.length >= 10) break;
      const modelCode = parseInt(model.codigo, 10);
      let years: ApiNamed[] = [];
      try {
        years = await apiGet<ApiNamed[]>(`/marcas/${brandCode}/modelos/${modelCode}/anos`);
      } catch {
        continue;
      }
      const yearOptions = years.filter(y => y.codigo.startsWith(`${car.year}-`));
      for (const yearOption of yearOptions) {
        if (candidates.length >= 10) break;
        try {
          const v = await apiGet<ApiValue>(
            `/marcas/${brandCode}/modelos/${modelCode}/anos/${yearOption.codigo}`,
          );
          const info = toFipeInfo(brandCode, modelCode, yearOption.codigo, v);
          const name = normalize(info.modelName);
          let score = 0;
          if (/\bex\b/.test(name)) score += carText.includes('ex') ? 4 : 2;
          if (name.includes('aut')) score += 2;
          if (name.includes('flex')) score += 1;
          candidates.push({ ...info, score });
        } catch {
          // One bad candidate must not sink the whole list.
        }
      }
    }
    return candidates.sort((a, b) => b.score - a.score
      || a.modelName.localeCompare(b.modelName));
  },
};
