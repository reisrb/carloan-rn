import { supabase, getUserId } from '../lib/supabase';
import { PlateLookup, PlateQuotaState } from '../types';

/**
 * Plate lookup ("Buscar pela placa") via the consulta-placa Edge
 * Function, which holds the Falcon DataHub key as a Supabase
 * secret and only answers authenticated users.
 *
 * Free-plan quota (~1 NEW plate/day) shapes the flow: before the
 * owner tries, getState() reads our own cache/quota tables
 * (migration 018) so the UI can show the saved info for an
 * already-consulted plate, or the day a new plate frees up when
 * today's quota is used — without calling the API in vain. The
 * lookup itself runs only on tap, never automatically.
 *
 * The full plate is never logged here.
 */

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
    timeZone: 'America/Sao_Paulo',
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(new Date(epochMs));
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

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_PLATE:
    'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
  VEHICLE_NOT_FOUND:
    'Não encontrei dados para essa placa. Confira se ela foi digitada certa ou preencha a ficha manualmente.',
  RATE_LIMITED:
    'Limite de consultas por hora atingido. Tente de novo em instantes.',
  PROVIDER_UNAVAILABLE:
    'A consulta de placa está indisponível agora. Tente de novo em instantes.',
  NOT_CONFIGURED:
    'Busca por placa ainda não configurada. Falta guardar a chave da Falcon no Supabase e implantar a função consulta-placa.',
  UNAUTHORIZED: 'Faça login para buscar pela placa.',
};

function isMissingTable(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? '').toLowerCase();
  return error.code === '42P01' || error.code === 'PGRST205'
    || msg.includes('plate_lookups') || msg.includes('plate_quota')
    || msg.includes('schema cache');
}

/** Pulls { code, message, nextAvailableAt } out of a functions error. */
async function readFunctionError(error: unknown): Promise<{
  code: string | null;
  message: string | null;
  nextAvailableAt: number | null;
  status: number | null;
}> {
  const err = error as {
    message?: string;
    context?: { status?: number; json?: () => Promise<unknown> };
  } | null;
  const status = err?.context?.status ?? null;
  try {
    const body = (await err?.context?.json?.()) as
      | { code?: string; message?: string; nextAvailableAt?: number }
      | undefined;
    if (body?.code || body?.message) {
      return {
        code: body.code ?? null,
        message: body.message ?? null,
        nextAvailableAt: body.nextAvailableAt ?? null,
        status,
      };
    }
  } catch {
    // Non-JSON error body (e.g. function not deployed yet).
  }
  return { code: null, message: err?.message ?? null, nextAvailableAt: null, status };
}

export const plateService = {
  /**
   * Cache/quota state for the typed plate, read from our own
   * tables (no Falcon call): saved result when the plate was
   * already consulted, and when a new plate frees up if today's
   * daily quota is used. Degrades to cacheMissing before
   * migration 018 runs.
   */
  async getState(plateText: string): Promise<PlateQuotaState> {
    const plate = normalizePlate(plateText);
    try {
      const userId = await getUserId();
      const [cacheRes, quotaRes] = await Promise.all([
        supabase.from('plate_lookups')
          .select('result')
          .eq('user_id', userId)
          .eq('plate', plate)
          .maybeSingle(),
        supabase.from('plate_quota')
          .select('resets_at')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);
      if (isMissingTable(cacheRes.error) || isMissingTable(quotaRes.error)) {
        return { cached: null, nextAvailableAt: null, cacheMissing: true };
      }
      const resetsAt = typeof quotaRes.data?.resets_at === 'number'
        ? quotaRes.data.resets_at
        : null;
      return {
        cached: (cacheRes.data?.result as PlateLookup | undefined) ?? null,
        nextAvailableAt: resetsAt != null && resetsAt > Date.now() ? resetsAt : null,
        cacheMissing: false,
      };
    } catch {
      return { cached: null, nextAvailableAt: null, cacheMissing: true };
    }
  },

  /**
   * One lookup through the Edge Function (which itself answers
   * from cache and refuses new plates while the daily quota is
   * used). Throws PlateLookupError with a pt-BR, actionable
   * message for every failure mode.
   */
  async lookup(plateText: string): Promise<{
    result: PlateLookup;
    cached: boolean;
    cacheMissing: boolean;
    nextAvailableAt: number | null;
  }> {
    const plate = normalizePlate(plateText);
    if (!PLATE_RE.test(plate)) {
      throw new PlateLookupError('INVALID_PLATE', ERROR_MESSAGES.INVALID_PLATE);
    }

    let data: unknown;
    let error: unknown;
    try {
      const res = await supabase.functions.invoke('consulta-placa', {
        body: { placa: plate },
      });
      data = res.data;
      error = res.error;
    } catch {
      throw new PlateLookupError('PROVIDER_UNAVAILABLE', ERROR_MESSAGES.PROVIDER_UNAVAILABLE);
    }

    if (error) {
      const { code, message, nextAvailableAt, status } = await readFunctionError(error);
      if (code === 'DAILY_QUOTA_USED') {
        throw new PlateLookupError(
          code,
          message ?? 'A consulta de placa nova de hoje já foi feita.',
          nextAvailableAt,
        );
      }
      if (code && ERROR_MESSAGES[code]) {
        throw new PlateLookupError(code, ERROR_MESSAGES[code], nextAvailableAt);
      }
      // Function not deployed yet surfaces as a 404 / fetch failure
      // from the functions gateway, without our JSON body.
      if (status === 404 || status == null) {
        throw new PlateLookupError('NOT_CONFIGURED', ERROR_MESSAGES.NOT_CONFIGURED);
      }
      if (message && /[áàâãéêíóôõúç]/i.test(message)) {
        throw new PlateLookupError(code ?? 'UNKNOWN', message, nextAvailableAt);
      }
      throw new PlateLookupError('PROVIDER_UNAVAILABLE', ERROR_MESSAGES.PROVIDER_UNAVAILABLE);
    }

    const payload = data as (PlateLookup & {
      code?: string;
      message?: string;
      cached?: boolean;
      cacheMissing?: boolean;
      nextAvailableAt?: number | null;
    }) | null;
    if (!payload || payload.code) {
      const code = payload?.code ?? 'PROVIDER_UNAVAILABLE';
      throw new PlateLookupError(
        code,
        ERROR_MESSAGES[code] ?? ERROR_MESSAGES.PROVIDER_UNAVAILABLE,
        payload?.nextAvailableAt ?? null,
      );
    }
    const { cached, cacheMissing, nextAvailableAt, ...result } = payload;
    return {
      result: result as PlateLookup,
      cached: cached ?? false,
      cacheMissing: cacheMissing ?? false,
      nextAvailableAt: nextAvailableAt ?? null,
    };
  },
};
