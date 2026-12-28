import { supabase, getUserId } from '../lib/supabase';
import { PlateLookup, PlateQuotaState } from '../types';

/**
 * Plate lookup ("Buscar pela placa") straight from the app to the
 * Parallelum plates endpoint — same community provider as the
 * FIPE table already used, no account, key or backend:
 *   GET https://fipe.parallelum.com.br/api/v2/plates/{placa}
 * (Alpha endpoint; documented response: brand, model, year, color,
 * fuel, city, state, fipePrices[{codeFipe, model, price}], ...)
 *
 * Quota: 5 plate lookups/month without a token, reported in the
 * X-Plate-Quota-Limit / X-Plate-Quota-Remaining headers and
 * counted by the caller's IP — since the call leaves the owner's
 * device, in practice it is his quota. Our database record
 * (migration 018) is the bookkeeping shown in the UI: cached
 * results per plate and the last quota reading, so an already
 * consulted plate never calls the API again and an exhausted
 * month is shown before trying. On another network/device the
 * real remaining count may differ; a 429 updates the record.
 *
 * The lookup runs only on tap, never automatically. The full
 * plate is never logged here.
 *
 * One lookup per plate, ever (owner's rule): before any API call
 * the service checks the database (plate_lookups, plus the result
 * saved on the car row when editing) and returns the saved data
 * instead of calling the API again — there is no "search again".
 * A successful lookup is written to the database immediately,
 * before the car form is saved; if that write fails, the result
 * stays in memory and only the write is retried, never the query.
 */

const API_BASE = 'https://fipe.parallelum.com.br/api/v2/plates';
const TIME_ZONE = 'America/Sao_Paulo';

// Old format ABC1234 and Mercosul ABC1D23 share this shape.
const PLATE_RE = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;

export function normalizePlate(text: string): string {
  return text.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function isValidPlate(text: string): boolean {
  return PLATE_RE.test(normalizePlate(text));
}

/** "28/12/2026" in America/Sao_Paulo. */
export function formatPlateDate(epochMs: number): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE,
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(new Date(epochMs));
}

/** Current month key "2026-12" in America/Sao_Paulo. */
function currentMonthKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}`;
}

/** First day of next month (00:00 São Paulo) as epoch ms. */
function nextMonthStart(now = new Date()): number {
  const [year, month] = currentMonthKey(now).split('-').map(Number);
  // São Paulo is UTC-3 year-round (no DST since 2019).
  return Date.UTC(year, month, 1, 3, 0, 0);
}

export class PlateLookupError extends Error {
  code: string;
  nextAvailableAt: number | null;
  constructor(code: string, message: string, nextAvailableAt: number | null = null) {
    super(message);
    this.code = code;
    this.nextAvailableAt = nextAvailableAt;
  }
}

const MESSAGES = {
  verifyFailed:
    'Não consegui conferir no banco se essa placa já foi consultada, então não busquei de novo para não gastar outra consulta. Confira a conexão e tente outra vez.',
  invalid:
    'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
  notFound:
    'Não encontrei dados para essa placa. Confira se ela foi digitada certa ou preencha a ficha manualmente.',
  unavailable:
    'A consulta de placa está indisponível agora. Tente de novo em instantes.',
};

function quotaMessage(nextAvailableAt: number): string {
  return 'A cota de consultas de placa deste mês acabou (5 por mês sem '
    + `cadastro). Ela libera de novo em ${formatPlateDate(nextAvailableAt)}. `
    + 'Placas já consultadas continuam aparecendo dos dados salvos.';
}

type Dict = Record<string, unknown>;
const asDict = (v: unknown): Dict =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : {};

function pickText(d: Dict, keys: string[]): string | null {
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

function pickYear(d: Dict, keys: string[]): number | null {
  const text = pickText(d, keys);
  if (!text) return null;
  const match = text.match(/(19|20)\d{2}/);
  return match ? parseInt(match[0], 10) : null;
}

/** Defensive mapping of the documented PlateVehicle response. */
function toPlateLookup(plate: string, raw: unknown): PlateLookup {
  const v = asDict(raw);
  const fipePrices = Array.isArray(v.fipePrices)
    ? v.fipePrices.map(item => {
        const f = asDict(item);
        return {
          codeFipe: pickText(f, ['codeFipe', 'codigoFipe', 'code']),
          model: pickText(f, ['model', 'modelo', 'name']),
          price: pickText(f, ['price', 'preco', 'valor']),
        };
      })
    : [];
  return {
    plate,
    vehicle: {
      brand: pickText(v, ['brand', 'marca']),
      model: pickText(v, ['model', 'modelo']),
      version: pickText(v, ['version', 'versao']),
      year: pickYear(v, ['year', 'ano', 'manufactureYear', 'anoFabricacao']),
      modelYear: pickYear(v, ['modelYear', 'anoModelo']),
      color: pickText(v, ['color', 'cor']),
      fuel: pickText(v, ['fuel', 'combustivel']),
      city: pickText(v, ['city', 'municipio', 'cidade']),
      state: pickText(v, ['state', 'uf', 'estado']),
      type: pickText(v, ['segment', 'type', 'tipo', 'especie']),
    },
    fipePrices,
    lookedUpAt: Date.now(),
  };
}

function headerNumber(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw == null) return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

function isMissingTable(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return error.code === '42P01' || error.code === 'PGRST205'
    || msg.includes('plate_lookups') || msg.includes('plate_quota')
    || msg.includes('schema cache');
}

interface QuotaReading {
  limit: number | null;
  remaining: number | null;
  resetsAt: number | null;
}

export interface PlateSaveOutcome {
  /** True only when plate + data (and quota/car row) are in the DB. */
  saved: boolean;
  /** True when migration 018 has not run yet. */
  cacheMissing: boolean;
}

export interface PlateLookupOutcome extends PlateSaveOutcome {
  result: PlateLookup;
  /** True when the data came from the database, with no API call. */
  fromCache: boolean;
  quotaLimit: number | null;
  quotaRemaining: number | null;
  nextAvailableAt: number | null;
}

/**
 * Immediate persistence of a successful lookup: plate_lookups
 * (insert-ignore, so the first saved result is never overwritten),
 * plate_quota reading, and — when editing an existing car — the
 * car row itself, all before the car form is saved. Any failure
 * makes saved=false; the caller keeps the result in memory and
 * retries only this write, never the API query.
 */
async function saveLookupInternal(
  userId: string,
  result: PlateLookup,
  quota: QuotaReading,
  carId?: string | null,
): Promise<PlateSaveOutcome> {
  let saved = true;
  let cacheMissing = false;
  const { error: cacheError } = await supabase.from('plate_lookups').upsert(
    {
      user_id: userId,
      plate: result.plate,
      result,
      looked_up_at: result.lookedUpAt,
    },
    { onConflict: 'user_id,plate', ignoreDuplicates: true },
  );
  if (cacheError) {
    saved = false;
    cacheMissing = isMissingTable(cacheError) || cacheMissing;
  }
  if (quota.limit != null || quota.remaining != null || quota.resetsAt != null) {
    const { error } = await supabase.from('plate_quota').upsert({
      user_id: userId,
      quota_limit: quota.limit,
      quota_remaining: quota.remaining,
      quota_month: currentMonthKey(),
      resets_at: quota.resetsAt
        ?? (quota.remaining === 0 ? nextMonthStart() : null),
      updated_at: Date.now(),
    });
    if (error) {
      saved = false;
      cacheMissing = isMissingTable(error) || cacheMissing;
    }
  }
  if (carId) {
    const { error } = await supabase.from('financings')
      .update({ plate_lookup: result, plate_lookup_at: result.lookedUpAt })
      .eq('id', carId);
    if (error) {
      saved = false;
      const msg = (error.message ?? '').toLowerCase();
      cacheMissing = msg.includes('plate_lookup')
        || msg.includes('schema cache') || cacheMissing;
    }
  }
  return { saved, cacheMissing };
}

export const plateService = {
  /**
   * Cache/quota state for the typed plate, read from our own
   * tables (no API call): saved result when the plate was already
   * consulted, remaining lookups this month when known, and when
   * the quota frees up if it is exhausted. Degrades to
   * cacheMissing before migration 018 runs.
   */
  async getState(plateText: string): Promise<PlateQuotaState> {
    const empty: PlateQuotaState = {
      cached: null, quotaLimit: null, quotaRemaining: null,
      nextAvailableAt: null, cacheMissing: true, verifyFailed: false,
    };
    try {
      const userId = await getUserId();
      const [cacheRes, quotaRes] = await Promise.all([
        supabase.from('plate_lookups')
          .select('result')
          .eq('user_id', userId)
          .eq('plate', normalizePlate(plateText))
          .maybeSingle(),
        supabase.from('plate_quota')
          .select('quota_limit, quota_remaining, quota_month, resets_at')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);
      if (isMissingTable(cacheRes.error) || isMissingTable(quotaRes.error)) {
        return empty;
      }
      if (cacheRes.error || quotaRes.error) {
        // Could not verify whether the plate was already consulted:
        // the UI must not spend another lookup on a guess.
        return { ...empty, cacheMissing: false, verifyFailed: true };
      }
      const quota = quotaRes.data;
      const sameMonth = quota?.quota_month === currentMonthKey();
      const remaining = sameMonth ? quota?.quota_remaining ?? null : null;
      const resetsAt = typeof quota?.resets_at === 'number' ? quota.resets_at : null;
      return {
        cached: (cacheRes.data?.result as PlateLookup | undefined) ?? null,
        quotaLimit: sameMonth ? quota?.quota_limit ?? null : null,
        quotaRemaining: remaining,
        nextAvailableAt: remaining === 0
          ? (resetsAt != null && resetsAt > Date.now() ? resetsAt : nextMonthStart())
          : null,
        cacheMissing: false,
        verifyFailed: false,
      };
    } catch {
      return { ...empty, cacheMissing: false, verifyFailed: true };
    }
  },

  /**
   * Retry ONLY the database write of a lookup that already
   * succeeded (e.g. migration 018 had not run, or no network).
   * Never calls the plate API again.
   */
  async saveLookup(
    result: PlateLookup,
    quota: { limit: number | null; remaining: number | null; resetsAt?: number | null },
    carId?: string | null,
  ): Promise<PlateSaveOutcome> {
    const userId = await getUserId().catch(() => null);
    if (!userId) return { saved: false, cacheMissing: false };
    return saveLookupInternal(userId, result, {
      limit: quota.limit, remaining: quota.remaining,
      resetsAt: quota.resetsAt ?? null,
    }, carId).catch(() => ({ saved: false, cacheMissing: false }));
  },

  /**
   * The one and only lookup for a plate. First checks the
   * database (and the result saved on the car, when editing):
   * already consulted plates return the saved data with NO API
   * call. Only a never-consulted plate reaches the Parallelum
   * endpoint, and its result is written to the database
   * immediately on success. Throws PlateLookupError with a
   * pt-BR, actionable message for every failure mode.
   */
  async lookup(
    plateText: string,
    options?: { carId?: string | null; savedLookup?: PlateLookup | null },
  ): Promise<PlateLookupOutcome> {
    const plate = normalizePlate(plateText);
    if (!PLATE_RE.test(plate)) {
      throw new PlateLookupError('INVALID_PLATE', MESSAGES.invalid);
    }
    const userId = await getUserId().catch(() => null);
    if (!userId) {
      // Without a session we can neither verify nor save, so the
      // one lookup must not be spent.
      throw new PlateLookupError('VERIFY_FAILED', MESSAGES.verifyFailed);
    }

    // One-time lock, part 1: result already saved on the car row.
    const onCar = options?.savedLookup?.plate === plate
      ? options.savedLookup
      : null;
    if (onCar) {
      // Backfill plate_lookups/quota bookkeeping without any
      // API call; the data is already saved with the car either way.
      const backfill = userId
        ? await saveLookupInternal(userId, onCar, {
            limit: null, remaining: null, resetsAt: null,
          }, options?.carId).catch(() => ({ saved: false, cacheMissing: true }))
        : { saved: false, cacheMissing: true };
      return {
        result: onCar, fromCache: true, saved: true,
        cacheMissing: backfill.cacheMissing,
        quotaLimit: null, quotaRemaining: null, nextAvailableAt: null,
      };
    }

    // One-time lock, part 2: plate already in plate_lookups.
    // If the check itself fails (network), do not guess and do
    // not spend another lookup. A missing table (migration 018
    // not run yet) is the only case allowed through, and the
    // result then stays unsaved-in-memory until the write works.
    if (userId) {
      const state = await plateService.getState(plate);
      if (state.cached) {
        if (options?.carId) {
          await saveLookupInternal(userId, state.cached, {
            limit: null, remaining: null, resetsAt: null,
          }, options.carId).catch(() => null);
        }
        return {
          result: state.cached, fromCache: true, saved: true,
          cacheMissing: false,
          quotaLimit: state.quotaLimit,
          quotaRemaining: state.quotaRemaining,
          nextAvailableAt: state.nextAvailableAt,
        };
      }
      if (state.verifyFailed) {
        throw new PlateLookupError('VERIFY_FAILED', MESSAGES.verifyFailed);
      }
      if (state.nextAvailableAt != null && state.nextAvailableAt > Date.now()) {
        throw new PlateLookupError(
          'QUOTA_EXHAUSTED',
          quotaMessage(state.nextAvailableAt),
          state.nextAvailableAt,
        );
      }
    }

    let resp: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      resp = await fetch(`${API_BASE}/${plate}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch {
      throw new PlateLookupError('PROVIDER_UNAVAILABLE', MESSAGES.unavailable);
    } finally {
      clearTimeout(timer);
    }

    const quota: QuotaReading = {
      limit: headerNumber(resp.headers, 'x-plate-quota-limit'),
      remaining: headerNumber(resp.headers, 'x-plate-quota-remaining'),
      resetsAt: null,
    };
    const resetHeader = resp.headers.get('x-plate-quota-reset')
      ?? resp.headers.get('x-ratelimit-reset');
    if (resetHeader) {
      const asNumber = Number(resetHeader);
      const parsed = Number.isFinite(asNumber) && asNumber > 0
        ? (asNumber < 1e12 ? asNumber * 1000 : asNumber)
        : Date.parse(resetHeader);
      if (Number.isFinite(parsed)) quota.resetsAt = parsed;
    }

    if (resp.status === 429) {
      // Monthly plate quota (or general rate limit): record the
      // exhausted reading so the UI shows the free-up day.
      const nextAvailableAt = quota.resetsAt ?? nextMonthStart();
      if (userId) {
        await supabase.from('plate_quota').upsert({
          user_id: userId,
          quota_limit: quota.limit,
          quota_remaining: 0,
          quota_month: currentMonthKey(),
          resets_at: nextAvailableAt,
          updated_at: Date.now(),
        }).then(() => null, () => null);
      }
      throw new PlateLookupError('QUOTA_EXHAUSTED', quotaMessage(nextAvailableAt), nextAvailableAt);
    }
    if (resp.status === 404) {
      throw new PlateLookupError('VEHICLE_NOT_FOUND', MESSAGES.notFound);
    }
    if (resp.status === 400 || resp.status === 422) {
      throw new PlateLookupError('INVALID_PLATE', MESSAGES.invalid);
    }
    if (!resp.ok) {
      throw new PlateLookupError('PROVIDER_UNAVAILABLE', MESSAGES.unavailable);
    }

    const payload = await resp.json().catch(() => null);
    if (payload == null) {
      throw new PlateLookupError('PROVIDER_UNAVAILABLE', MESSAGES.unavailable);
    }
    const result = toPlateLookup(plate, payload);
    // Save plate + data to the database right now, before the
    // car form is saved. A failed write does not fail the
    // lookup: saved=false tells the UI to keep the result in
    // memory and offer retrying only the write.
    const write = userId
      ? await saveLookupInternal(userId, result, quota, options?.carId)
          .catch(() => ({ saved: false, cacheMissing: false }))
      : { saved: false, cacheMissing: false };
    return {
      result,
      fromCache: false,
      saved: write.saved,
      cacheMissing: write.cacheMissing,
      quotaLimit: quota.limit,
      quotaRemaining: quota.remaining,
      nextAvailableAt: quota.remaining === 0
        ? (quota.resetsAt ?? nextMonthStart())
        : null,
    };
  },
};
