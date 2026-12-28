import { supabase } from '../lib/supabase';
import { PlateLookup } from '../types';

/**
 * Plate lookup ("Buscar pela placa") via the consulta-placa Edge
 * Function, which holds the Simples API key as a Supabase secret
 * and only answers authenticated users. Each lookup costs R$ 0,10
 * on the owner's balance, so it runs only when the owner taps the
 * button — never automatically — and the result is cached on the
 * car row (migration 018) when the car is saved.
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

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_PLATE:
    'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
  VALIDATION_ERROR:
    'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234 (antigo).',
  VEHICLE_NOT_FOUND:
    'Não encontrei dados para essa placa. Confira se ela foi digitada certa ou preencha a ficha manualmente.',
  INSUFFICIENT_BALANCE:
    'O saldo da Simples API acabou. Recarregue o saldo para voltar a buscar pela placa.',
  RATE_LIMIT_EXCEEDED:
    'Muitas buscas seguidas. Espere um instante e tente de novo.',
  VEHICLE_API_UNAVAILABLE:
    'A consulta de placa está indisponível agora. Tente de novo em instantes.',
  NOT_CONFIGURED:
    'Busca por placa ainda não configurada. Falta guardar a chave da Simples API no Supabase e implantar a função consulta-placa.',
  UNAUTHORIZED: 'Faça login para buscar pela placa.',
};

const NOT_CONFIGURED_MESSAGE = ERROR_MESSAGES.NOT_CONFIGURED;

/** Pulls { code, message } out of a supabase-js functions error. */
async function readFunctionError(
  error: unknown,
): Promise<{ code: string | null; message: string | null; status: number | null }> {
  const err = error as {
    message?: string;
    context?: { status?: number; json?: () => Promise<unknown> };
  } | null;
  const status = err?.context?.status ?? null;
  try {
    const body = (await err?.context?.json?.()) as
      | { code?: string; message?: string }
      | undefined;
    if (body?.code || body?.message) {
      return { code: body.code ?? null, message: body.message ?? null, status };
    }
  } catch {
    // Non-JSON error body (e.g. function not deployed yet).
  }
  return { code: null, message: err?.message ?? null, status };
}

export const plateService = {
  /**
   * One paid lookup. Throws an Error with a pt-BR, actionable
   * message for every failure mode (invalid plate, no data,
   * balance, provider down, function not configured/deployed).
   */
  async lookup(plateText: string): Promise<PlateLookup> {
    const plate = normalizePlate(plateText);
    if (!PLATE_RE.test(plate)) {
      throw new Error(ERROR_MESSAGES.INVALID_PLATE);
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
      throw new Error(ERROR_MESSAGES.VEHICLE_API_UNAVAILABLE);
    }

    if (error) {
      const { code, message, status } = await readFunctionError(error);
      if (code && ERROR_MESSAGES[code]) throw new Error(ERROR_MESSAGES[code]);
      // Function not deployed yet surfaces as a 404 / fetch failure
      // from the functions gateway, without our JSON body.
      if (status === 404 || status == null) throw new Error(NOT_CONFIGURED_MESSAGE);
      if (message && /[áàâãéêíóôõúç]/i.test(message)) throw new Error(message);
      throw new Error(ERROR_MESSAGES.VEHICLE_API_UNAVAILABLE);
    }

    const result = data as PlateLookup & { code?: string; message?: string };
    if (!result || result.code) {
      const code = result?.code ?? '';
      throw new Error(ERROR_MESSAGES[code] ?? ERROR_MESSAGES.VEHICLE_API_UNAVAILABLE);
    }
    return result;
  },
};
