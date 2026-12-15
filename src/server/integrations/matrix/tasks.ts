// Tasks and approvals of the whole suite (Norma 2.4, contract norma/contrats/taches-v1.md § 4): read in matrix.pub_taches for
// the signed-in person (`personne_id` = the Clavis `oid`, and `pour_le_compte_de` for the stand-ins), with
// matrix.pub_taches_sources for the « source unavailable » banner (VECTOR_SUITE_TASKS=views, link `lecture matrix.pub_taches`
// granted to vector_app by Matrix). Mode `simulation`: fictitious rows of other tools dated from the business day, for the
// demonstration. Never throws: a view that cannot be read gives the banner « Matrix: source unavailable ». Vector's own rows
// (published_tasks) are read by src/server/dal/tasks.ts and shown whatever Matrix answers. Taken from Ingenium's connector.
import { sql } from 'drizzle-orm';
import { addDays, dedupe, PUB_TACHES_COLUMNS, rowProblems, type TaskRow } from '@norma/charte/ds/task-rules';
import type { SuiteTasksMode } from '@/server/config/parse';
import type { DB } from '@/server/db/types';
import { log } from '@/server/log';

export const SUITE_TASKS_VIEWS = { tasks: 'matrix.pub_taches', sources: 'matrix.pub_taches_sources' } as const;

export interface SuiteTasks {
  rows: TaskRow[];
  /** Tools whose publication could not be read (banner). */
  unavailable: string[];
  /** The rows of the other tools are the demonstration's simulation. */
  simulated: boolean;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : null);
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 10) : null);

/** A row of matrix.pub_taches as the charter's components read it; null when it breaks the contract. */
export function taskRowOf(r: Record<string, unknown>): TaskRow | null {
  const row = {
    ...r,
    echeance: day(r.echeance),
    cree_le: iso(r.cree_le) ?? undefined,
    maj_le: iso(r.maj_le) ?? '',
    personne_id: r.personne_id == null ? '' : String(r.personne_id),
    pour_le_compte_de: r.pour_le_compte_de == null ? null : String(r.pour_le_compte_de),
    actions: Array.isArray(r.actions) ? r.actions : [],
    version: r.version == null ? '' : String(r.version),
  } as unknown as TaskRow;
  return rowProblems(row).length ? null : row;
}

const DEMO_PERSON = '00000000-0000-4000-8000-000000000001';

/** Fictitious rows of the other tools (simulation), dated from the business day `today`: never a real person or project. */
export function simulatedSuiteTasks(today: string, now = new Date()): TaskRow[] {
  const at = now.toISOString();
  const base = { personne_id: DEMO_PERSON, pour_le_compte_de: null, resultat: null, sensible: false, decision_a_distance: false, site: null, filiale: null, cree_le: at, maj_le: at } as const;
  return [
    { ...base, outil: 'keystone', tache_id: 'activity:HLT-026-EXP-02', nature: 'tache', type: 'activity', type_libelle: 'Activité du planning', type_libelle_en: 'Planning activity', objet_ref: 'HLT-026', titre: 'Confirmer la date de mise à disposition des caisses au chantier', etat: 'a_faire', echeance: addDays(today, 2), priorite: 'haute', actions: ['ouvrir', 'commenter'], projet: 'HLT-026', lien: 'https://keystone.example/projects/HLT-026/schedule', version: '3' },
    { ...base, outil: 'modulus', tache_id: 'offer_review:AF-2026-0052-A', nature: 'approbation', type: 'offer_review', type_libelle: 'Revue d’offre', type_libelle_en: 'Offer review', objet_ref: 'AF-2026-0052', titre: 'Pièces de rechange — délai de transport à valider', etat: 'a_faire', echeance: addDays(today, 1), priorite: 'normale', actions: ['ouvrir', 'approuver', 'refuser'], projet: null, lien: 'https://modulus.example/deals/AF-2026-0052', version: '2' },
    { ...base, outil: 'codex', tache_id: 'step:PRO-LOG-0004-B-1', nature: 'approbation', type: 'circuit_step', type_libelle: 'Étape de circuit', type_libelle_en: 'Approval step', objet_ref: 'PRO-LOG-0004', titre: 'Procédure d’emballage des pièces lourdes, révision B — vérification', etat: 'a_faire', echeance: addDays(today, 4), priorite: 'normale', actions: ['ouvrir', 'approuver', 'refuser'], projet: null, lien: 'https://codex.example/documents/PRO-LOG-0004', version: '5' },
    { ...base, outil: 'vigie', tache_id: 'action:AC-260188', nature: 'tache', type: 'action', type_libelle: 'Action QSE', type_libelle_en: 'QHSE action', objet_ref: 'AC-260188', titre: 'Former l’équipe de colisage au marquage des marchandises dangereuses', etat: 'en_cours', echeance: addDays(today, -2), priorite: 'normale', actions: ['ouvrir'], projet: null, lien: 'https://vigie.example/actions?sel=AC-260188', version: '4' },
    { ...base, outil: 'arche', tache_id: 'action:CPX-SAI-2026-01:A-3', nature: 'tache', type: 'capex_action', type_libelle: 'Action du CAPEX', type_libelle_en: 'CAPEX action', objet_ref: 'CPX-SAI-2026-01', titre: 'Chiffrer le transport de la ligne neuve', etat: 'faite', echeance: addDays(today, -6), priorite: 'normale', actions: ['ouvrir'], projet: null, lien: 'https://arche.example/capex/CPX-SAI-2026-01/actions', version: '2' },
  ];
}

/** The person's tasks and approvals of the whole suite (deduplicated). `personId` is the Clavis `oid` (null in demo mode). */
export async function readSuiteTasks(db: DB, opts: { mode: SuiteTasksMode; personId: string | null; today: string }): Promise<SuiteTasks> {
  if (opts.mode === 'off') return { rows: [], unavailable: [], simulated: false };
  if (opts.mode === 'simulation') return { rows: dedupe(simulatedSuiteTasks(opts.today)), unavailable: [], simulated: true };
  if (!opts.personId) return { rows: [], unavailable: [], simulated: false };
  try {
    const r = await db.execute(sql`select ${sql.raw(PUB_TACHES_COLUMNS.join(', '))} from ${sql.raw(SUITE_TASKS_VIEWS.tasks)}
      where personne_id::text = ${opts.personId} or pour_le_compte_de::text = ${opts.personId}`);
    const rows = dedupe((r.rows as Record<string, unknown>[]).map(taskRowOf).filter((x): x is TaskRow => !!x));
    let unavailable: string[] = [];
    try {
      const s = await db.execute(sql`select outil from ${sql.raw(SUITE_TASKS_VIEWS.sources)} where etat <> 'ok' order by outil`);
      unavailable = (s.rows as { outil: string }[]).map((x) => x.outil);
    } catch {
      unavailable = [];
    }
    return { rows, unavailable, simulated: false };
  } catch (e) {
    log.warn('matrix.pub_taches not read', { component: 'matrix', error: e instanceof Error ? e.message : String(e) });
    return { rows: [], unavailable: ['matrix'], simulated: false };
  }
}
