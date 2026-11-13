// cms F11 (LP-52): the default Page `code` of a page that has none. Pure rule, shared by the importer, the backfill and their tests.
// motmaina: String(legacy_motmaina_id). dr_tariq: fixed map legacy id -> code (page-codes.dr_tariq.json), because `about` etc. are already taken
// (`code` is unique across sites). Anything else: null (no default).
import { readFileSync } from 'node:fs';

export const DRT_CODES = JSON.parse(readFileSync(new URL('./page-codes.dr_tariq.json', import.meta.url), 'utf8'));

const usableId = (v) => { const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
export const hasCode = (v) => v !== null && v !== undefined && String(v).trim() !== '';

/** Default code of a page of `site` ('motmaina' | 'dr_tariq') with its legacy id, or null. */
export function defaultCode(site, legacyId, map = DRT_CODES) {
  const id = usableId(legacyId);
  if (id === null) return null;
  if (site === 'motmaina') return String(id);
  if (site === 'dr_tariq') return map[String(id)] ?? null;
  return null;
}

/** The code to write: an existing code always wins (never overwritten), then the legacy code, then the default. */
export const pickCode = ({ existing, legacy, fallback }) => [existing, legacy, fallback].map((v) => (hasCode(v) ? String(v).trim() : null)).find(Boolean) ?? null;
