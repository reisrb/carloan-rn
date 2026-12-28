// Supabase Edge Function: consulta-placa
// Looks up vehicle data by license plate via the Falcon DataHub
// (free plan) and returns a small, typed JSON for the app.
//
// Free-plan quota: about 1 NEW plate per day (plates already in
// their base keep answering) plus an hourly request limit. So this
// function, before calling Falcon:
//   1. answers from our own cache (plate_lookups) when this user
//      already consulted the plate — no API call at all;
//   2. refuses a new plate when the recorded daily quota is used
//      (plate_quota), returning when it resets instead of calling
//      the API in vain;
// and after a successful new lookup it records cache + quota use.
// A 402 vehicle_daily_quota_exceeded from Falcon stores its
// resets_at so the UI shows the right day. Reference timezone is
// America/Sao_Paulo; the API's resets_at wins when present.
//
// Only authenticated CarLoan users may call it. The Falcon key
// (fdx_..., ability data:read) lives in the project secret
// FALCON_DATAHUB_API_KEY (never commit it):
//   supabase secrets set FALCON_DATAHUB_API_KEY=fdx_...
//   supabase functions deploy consulta-placa
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected
// automatically. The full plate is never logged.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Production base from the official SDKs; vehicle route is
// GET {base}/private/v1/vehicles/{placa}/search with Bearer fdx_.
const FALCON_BASE = 'https://beta.falcon-server.com.br:8443/data-hub';
const TIME_ZONE = 'America/Sao_Paulo';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Old format ABC1234 and Mercosul ABC1D23 share this shape.
const PLATE_RE = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function fail(code: string, message: string, status: number, extra: Dict = {}) {
  return json({ code, message, ...extra }, status);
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

function pickNumber(d: Dict, keys: string[]): number | null {
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
      const n = parseFloat(v.replace(',', '.'));
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function pickBool(d: Dict, keys: string[]): boolean | null {
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const t = v.trim().toLowerCase();
      if (['true', 'sim', '1'].includes(t)) return true;
      if (['false', 'nao', 'não', '0'].includes(t)) return false;
    }
    if (typeof v === 'number') return v !== 0;
  }
  return null;
}

/** Falcon vehicle fields (pt-BR names, with en aliases just in case). */
function normalizeVehicle(raw: unknown) {
  const v = asDict(raw);
  return {
    brand: pickText(v, ['marca', 'brand', 'make']),
    model: pickText(v, ['modelo', 'model']),
    version: pickText(v, ['versao', 'version', 'trim']),
    year: pickNumber(v, ['ano_fabricacao', 'ano', 'year', 'manufacture_year']),
    modelYear: pickNumber(v, ['ano_modelo', 'model_year']),
    color: pickText(v, ['cor', 'color']),
    fuel: pickText(v, ['combustivel', 'fuel', 'fuel_type']),
    city: pickText(v, ['municipio', 'cidade', 'city']),
    state: pickText(v, ['uf', 'estado', 'state']),
    type: pickText(v, ['tipo', 'type', 'especie', 'species']),
    theft: pickBool(v, [
      'roubo', 'furto', 'roubo_furto', 'indicador_roubo', 'indicio_roubo',
      'theft', 'stolen',
    ]),
  };
}

/** Next midnight in America/Sao_Paulo, as epoch ms. */
function nextMidnightSaoPaulo(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  // São Paulo is UTC-3 year-round (no DST since 2019).
  return Date.UTC(get('year'), get('month') - 1, get('day') + 1, 3, 0, 0);
}

function formatDatePtBr(epochMs: number): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(new Date(epochMs));
}

function quotaUsedMessage(nextAvailableAt: number): string {
  return 'A consulta de placa nova de hoje já foi feita (o plano grátis '
    + 'libera 1 placa nova por dia). Você pode consultar outra placa a '
    + `partir de ${formatDatePtBr(nextAvailableAt)}. Placas já consultadas `
    + 'continuam aparecendo dos dados salvos.';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') {
    return fail('METHOD_NOT_ALLOWED', 'Método não permitido.', 405);
  }

  try {
    // Auth first: only a logged-in CarLoan user may spend quota.
    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) return fail('UNAUTHORIZED', 'Faça login para buscar pela placa.', 401);

    const supa = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data: { user }, error: userErr } = await supa.auth.getUser(jwt);
    if (userErr || !user) {
      return fail('UNAUTHORIZED', 'Faça login para buscar pela placa.', 401);
    }

    const body = await req.json().catch(() => null);
    const plate = String(asDict(body).placa ?? asDict(body).plate ?? '')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase();
    // Validate before anything else so an invalid plate never
    // spends quota.
    if (!PLATE_RE.test(plate)) {
      return fail(
        'INVALID_PLATE',
        'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
        422,
      );
    }

    // 1) Our cache: already consulted by this user -> no API call.
    //    Missing tables (migration 018 not run) degrade to no cache.
    let cacheMissing = false;
    const { data: cachedRow, error: cacheErr } = await supa
      .from('plate_lookups')
      .select('result')
      .eq('user_id', user.id)
      .eq('plate', plate)
      .maybeSingle();
    if (cacheErr) cacheMissing = true;
    if (cachedRow?.result) {
      return json({ ...asDict(cachedRow.result), cached: true, cacheMissing });
    }

    // 2) Recorded daily quota: new plate while used -> do not call
    //    the API in vain; tell the UI the day it frees up.
    const { data: quotaRow, error: quotaErr } = await supa
      .from('plate_quota')
      .select('resets_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (quotaErr) cacheMissing = true;
    const recordedReset = typeof quotaRow?.resets_at === 'number'
      ? quotaRow.resets_at
      : null;
    if (recordedReset != null && recordedReset > Date.now()) {
      return fail('DAILY_QUOTA_USED', quotaUsedMessage(recordedReset), 402, {
        nextAvailableAt: recordedReset,
      });
    }

    const apiKey = Deno.env.get('FALCON_DATAHUB_API_KEY');
    if (!apiKey) {
      return fail(
        'NOT_CONFIGURED',
        'Busca por placa ainda não configurada. Falta guardar a chave da Falcon no Supabase.',
        503,
      );
    }

    let resp: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      resp = await fetch(
        `${FALCON_BASE}/private/v1/vehicles/${plate}/search`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
            // The DataHub WAF blocks some default user agents.
            'User-Agent': 'Mozilla/5.0 (compatible; CarLoan/1.0)',
          },
          signal: controller.signal,
        },
      );
    } catch {
      return fail(
        'PROVIDER_UNAVAILABLE',
        'A consulta de placa está indisponível agora. Tente de novo em instantes.',
        503,
      );
    } finally {
      clearTimeout(timer);
    }

    const payload = await resp.json().catch(() => null);
    const root = asDict(payload);

    if (!resp.ok || payload == null) {
      const code = pickText(root, ['code'])
        ?? pickText(asDict(root.error), ['type', 'code']);

      // Daily new-plate quota at Falcon: store resets_at (the API's
      // own reset moment wins) so the UI shows the right day.
      if (resp.status === 402 && code === 'vehicle_daily_quota_exceeded') {
        const resetsRaw = pickText(asDict(root.data), ['resets_at'])
          ?? pickText(root, ['resets_at']);
        const parsed = resetsRaw ? Date.parse(resetsRaw) : NaN;
        const nextAvailableAt = Number.isFinite(parsed)
          ? parsed
          : nextMidnightSaoPaulo();
        if (!cacheMissing) {
          await supa.from('plate_quota').upsert({
            user_id: user.id,
            last_new_plate_at: Date.now(),
            resets_at: nextAvailableAt,
            updated_at: Date.now(),
          });
        }
        return fail('DAILY_QUOTA_USED', quotaUsedMessage(nextAvailableAt), 402, {
          nextAvailableAt,
        });
      }
      if (resp.status === 429) {
        const retryAfter = pickNumber(root, ['retry_after'])
          ?? (Number(resp.headers.get('Retry-After')) || null);
        return fail(
          'RATE_LIMITED',
          retryAfter
            ? `Limite de consultas por hora atingido. Tente de novo em ${retryAfter} segundos.`
            : 'Limite de consultas por hora atingido. Tente de novo em instantes.',
          429,
          { retryAfter },
        );
      }
      if (resp.status === 404) {
        return fail(
          'VEHICLE_NOT_FOUND',
          'Não encontrei dados para essa placa. Confira se ela foi digitada certa ou preencha a ficha manualmente.',
          404,
        );
      }
      if (resp.status === 401 || resp.status === 403) {
        return fail(
          'NOT_CONFIGURED',
          'Busca por placa ainda não configurada: a chave da Falcon guardada no Supabase foi recusada (confira a chave e a permissão data:read).',
          503,
        );
      }
      if (resp.status === 422) {
        return fail(
          'INVALID_PLATE',
          'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
          422,
        );
      }
      return fail(
        'PROVIDER_UNAVAILABLE',
        'A consulta de placa está indisponível agora. Tente de novo em instantes.',
        503,
      );
    }

    // Envelope { success, message, data, ... }: data is the vehicle.
    const vehicleRaw = root.data ?? root;
    const result = {
      plate,
      vehicle: normalizeVehicle(vehicleRaw),
      lookedUpAt: Date.now(),
    };

    // Record cache + daily quota use (best effort when migration
    // 018 has not run yet — the lookup itself still succeeds).
    const nextAvailableAt = nextMidnightSaoPaulo();
    if (!cacheMissing) {
      const { error: saveErr } = await supa.from('plate_lookups').upsert({
        user_id: user.id,
        plate,
        result,
        looked_up_at: result.lookedUpAt,
      });
      if (saveErr) cacheMissing = true;
      await supa.from('plate_quota').upsert({
        user_id: user.id,
        last_new_plate_at: result.lookedUpAt,
        resets_at: nextAvailableAt,
        updated_at: Date.now(),
      });
    }

    return json({ ...result, cached: false, cacheMissing, nextAvailableAt });
  } catch {
    return fail(
      'INTERNAL_ERROR',
      'Algo deu errado na busca pela placa. Tente de novo em instantes.',
      500,
    );
  }
});
