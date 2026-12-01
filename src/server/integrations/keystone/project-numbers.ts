import 'server-only';
// Keystone connector (read-only, DK-3): the numbers of the project chrono Keystone reserved without a project
// (keystone.pub_numeros_projets, read by vector_app on the shared server). A spare part carries one (owner's answer D-3), so
// the number given by Modulus's API or typed in the form is checked there. Mode VECTOR_KEYSTONE_CHRONO:
// - off (default): not read — the number is checked by its format only, as before;
// - simulation: the reserved numbers of the demo data set (SIMULATED_RESERVED_NUMBERS), never the shared server;
// - views: one lookup of the view by its code; an unreadable view is the state "unavailable" (the caller refuses the request
//   with a clear reason, never a page error — Norma § 5).
import { sql } from 'drizzle-orm';
import type { ChronoReservation } from '@/domain/requests';
import { getConfig } from '@/server/config';
import type { KeystoneChronoMode } from '@/server/config/parse';
import { getDb } from '@/server/db/client';

/**
 * Numbers the simulation answers as reserved: the chrono numbers of Vector's demo spare parts (src/server/db/seed/demo.ts) and
 * a few free ones for a demonstration of the API or the form (fictitious, like the rest of the demo data set).
 */
export const SIMULATED_RESERVED_NUMBERS: readonly string[] = ['MCC-073', 'RGM-074', 'GHM-075', 'SMS-076', 'MCC-078', 'SMS-079', 'MCC-080', 'GHM-081'];

/** The reservation of `code` in Keystone's chrono, or why it is not known (`mode` defaults to VECTOR_KEYSTONE_CHRONO). */
export async function checkChronoNumber(code: string, mode: KeystoneChronoMode = getConfig().keystone.chrono): Promise<ChronoReservation> {
  if (mode === 'off') return { state: 'off' };
  if (mode === 'simulation') return SIMULATED_RESERVED_NUMBERS.includes(code) ? { state: 'reserved', tool: 'modulus', reference: null } : { state: 'not_reserved' };
  try {
    const db = await getDb();
    const r = await db.execute(sql`select code, outil, reference from keystone.pub_numeros_projets where code = ${code} limit 1`);
    const row = r.rows[0] as { code: string; outil: string | null; reference: string | null } | undefined;
    return row ? { state: 'reserved', tool: row.outil, reference: row.reference } : { state: 'not_reserved' };
  } catch (e) {
    return { state: 'unavailable', reason: e instanceof Error ? e.message.slice(0, 120) : 'unreadable' };
  }
}
