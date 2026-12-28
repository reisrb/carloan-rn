// Supabase Edge Function: consulta-placa
// Looks up vehicle data by license plate via the Simples API and
// returns a small, typed JSON for the app (vehicle data + FIPE
// suggestion when the plate is linked to a FIPE version).
//
// Only authenticated CarLoan users may call it — the lookup costs
// R$ 0,10 per query on the owner's Simples API balance, so nobody
// outside may spend it. The API key lives in the project secret
// SIMPLES_API_KEY (never commit it):
//   supabase secrets set SIMPLES_API_KEY=sk_live_...
//   supabase functions deploy consulta-placa
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically.
//
// The full plate is never logged.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

function fail(code: string, message: string, status: number) {
  return json({ code, message }, status);
}

type Dict = Record<string, unknown>;

const asDict = (v: unknown): Dict =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : {};

/** First non-empty string among alias keys (provider field names vary). */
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

function normalizeVehicle(raw: unknown) {
  const v = asDict(raw);
  return {
    brand: pickText(v, ['brand', 'marca', 'make']),
    model: pickText(v, ['model', 'modelo']),
    version: pickText(v, ['version', 'versao', 'trim']),
    year: pickNumber(v, ['year', 'ano', 'manufacture_year', 'ano_fabricacao']),
    modelYear: pickNumber(v, ['model_year', 'ano_modelo']),
    color: pickText(v, ['color', 'cor']),
    fuel: pickText(v, ['fuel', 'combustivel', 'fuel_type']),
    city: pickText(v, ['city', 'municipio', 'cidade']),
    state: pickText(v, ['state', 'uf', 'estado']),
    type: pickText(v, ['type', 'tipo', 'species', 'especie']),
  };
}

function normalizeFipe(raw: unknown) {
  if (raw == null) return null;
  const f = asDict(raw);
  const code = pickText(f, ['code', 'codigo', 'fipe_code']);
  const name = pickText(f, ['name', 'nome', 'version', 'versao']);
  if (!code && !name) return null;
  const levelRaw = (pickText(f, ['level', 'nivel']) ?? '').toLowerCase();
  return {
    code,
    name,
    brand: pickText(f, ['brand', 'marca']),
    modelYear: pickNumber(f, ['model_year', 'ano_modelo']),
    fuel: pickText(f, ['fuel', 'combustivel']),
    price: pickNumber(f, ['price', 'preco', 'valor']),
    priceMonth: pickText(f, ['price_month', 'mes', 'reference_month']),
    // 'exact' when only one FIPE version fits the plate,
    // 'probable' when the owner still has to confirm the version.
    level: levelRaw === 'exact' ? 'exact' : 'probable',
  };
}

const PROVIDER_ERRORS: Record<string, { status: number; message: string }> = {
  VEHICLE_NOT_FOUND: {
    status: 404,
    message: 'Não encontrei dados para essa placa. Confira se ela foi digitada certa ou preencha a ficha manualmente.',
  },
  INSUFFICIENT_BALANCE: {
    status: 402,
    message: 'O saldo da Simples API acabou. Recarregue o saldo para voltar a buscar pela placa.',
  },
  VALIDATION_ERROR: {
    status: 422,
    message: 'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
  },
  RATE_LIMIT_EXCEEDED: {
    status: 429,
    message: 'Muitas buscas seguidas. Espere um instante e tente de novo.',
  },
  VEHICLE_API_UNAVAILABLE: {
    status: 503,
    message: 'A consulta de placa está indisponível agora. Tente de novo em instantes.',
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') {
    return fail('METHOD_NOT_ALLOWED', 'Método não permitido.', 405);
  }

  try {
    // Auth first: only a logged-in CarLoan user may spend balance.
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
    // Validate before calling the provider so an invalid plate
    // never costs a query.
    if (!PLATE_RE.test(plate)) {
      return fail(
        'INVALID_PLATE',
        'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
        422,
      );
    }

    const apiKey = Deno.env.get('SIMPLES_API_KEY');
    if (!apiKey) {
      return fail(
        'NOT_CONFIGURED',
        'Busca por placa ainda não configurada. Falta guardar a chave da Simples API no Supabase.',
        503,
      );
    }

    let resp: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      resp = await fetch('https://api.simplesapi.com.br/v1/vehicle/plate', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ plate }),
        signal: controller.signal,
      });
    } catch {
      return fail(
        'VEHICLE_API_UNAVAILABLE',
        'A consulta de placa está indisponível agora. Tente de novo em instantes.',
        503,
      );
    } finally {
      clearTimeout(timer);
    }

    const payload = await resp.json().catch(() => null);
    if (!resp.ok || payload == null) {
      const code = pickText(asDict(payload), ['code']) ?? 'HTTP_ERROR';
      const known = PROVIDER_ERRORS[code];
      if (known) return fail(code, known.message, known.status);
      return fail(
        'VEHICLE_API_UNAVAILABLE',
        'A consulta de placa está indisponível agora. Tente de novo em instantes.',
        503,
      );
    }

    const data = asDict(payload);
    return json({
      plate,
      vehicle: normalizeVehicle(data.vehicle_info),
      fipe: normalizeFipe(data.fipe),
      lookedUpAt: Date.now(),
    });
  } catch {
    return fail(
      'INTERNAL_ERROR',
      'Algo deu errado na busca pela placa. Tente de novo em instantes.',
      500,
    );
  }
});
