// Vector's tasks and approvals published to the suite (Norma 2.4, contract norma/contrats/taches-v1.md). Pure: computed from
// what Vector already shows and already requires — no new business rule. Each type follows a queue Vector has:
//   request_triage       (approval) a submitted request waits for triage (Home « Requests to triage », right `triage`);
//   rfq_award            (approval) an RFQ sent with quotes received and none awarded (/rfq, right `quote`; booking waits on it);
//   compliance_clearance (task)     an international shipment not yet booked whose export checklist is not cleared (/customs,
//                                   right `comply`; booking waits on it, D-9: an expired screening counts as pending);
//   documents_late       (task)     documents due at a stage the shipment has reached are missing (Home « Documents late »,
//                                   right `track`);
//   incident_follow_up   (task)     an open incident or a claim sent (Home « Open incidents », /incidents, right `track`);
//   cost_reconciliation  (task)     invoiced cost lines not yet reconciled (closing waits on it, right `reconcile`).
// Recipients: the people holding the right; for a shipment's task, its coordinator alone when they hold the right (the person
// who accepted the request). Titles are neutral: references, the request or shipment title as typed, never a value, a price,
// a cost, an amount claimed or a partner contact (docs/spec/06 § 1, U-2).
import { can, type Right } from './rights';
import type { RoleKey } from '@/config/roles';

export type TaskType = 'request_triage' | 'rfq_award' | 'compliance_clearance' | 'documents_late' | 'incident_follow_up' | 'cost_reconciliation';
export type TaskNature = 'tache' | 'approbation';
export type TaskState = 'a_faire' | 'en_cours' | 'en_attente' | 'faite' | 'annulee';
export type TaskResult = 'approuvee' | 'refusee' | null;
export type TaskPriority = 'normale' | 'haute';
export type TaskAction = 'ouvrir' | 'commenter' | 'approuver' | 'refuser' | 'demarrer' | 'suspendre' | 'reprendre' | 'terminer';

export const TASK_TYPES: readonly TaskType[] = ['request_triage', 'rfq_award', 'compliance_clearance', 'documents_late', 'incident_follow_up', 'cost_reconciliation'];
export const TASK_STATES: readonly TaskState[] = ['a_faire', 'en_cours', 'en_attente', 'faite', 'annulee'];
export const TASK_ACTIONS: readonly TaskAction[] = ['ouvrir', 'commenter', 'approuver', 'refuser', 'demarrer', 'suspendre', 'reprendre', 'terminer'];

/** Each type: its nature, its French and English labels, and the right that works it. */
export const TASK_TYPE: Record<TaskType, { nature: TaskNature; fr: string; en: string; right: Right }> = {
  request_triage: { nature: 'approbation', fr: "Demande d'expédition à trier", en: 'Shipment request to triage', right: 'triage' },
  rfq_award: { nature: 'approbation', fr: 'Offres de transport à attribuer', en: 'Transport quotes to award', right: 'quote' },
  compliance_clearance: { nature: 'tache', fr: 'Conformité export à lever', en: 'Export compliance to clear', right: 'comply' },
  documents_late: { nature: 'tache', fr: "Documents d'expédition en retard", en: 'Shipping documents late', right: 'track' },
  incident_follow_up: { nature: 'tache', fr: 'Incident de transport à traiter', en: 'Transport incident to handle', right: 'track' },
  cost_reconciliation: { nature: 'tache', fr: 'Coûts à rapprocher', en: 'Costs to reconcile', right: 'reconcile' },
};

/** A person who may receive tasks: `key` identifies them in the projection; `userId` is their Vector account, if any. */
export interface TaskPerson { key: string; personId: string | null; userId: string | null; roles: readonly RoleKey[] }

export interface TaskRequestFacts {
  ref: string; title: string; state: string; urgency: string; neededOn: string; projectCode: string | null; projectSource: string | null; updatedAt: Date;
}
export interface TaskShipmentFacts {
  ref: string; title: string; state: string; coordinatorId: string | null; etd: string | null; updatedAt: Date;
  /** Keystone project of the shipment's requests (never a spare part's chrono number), else null. */
  projectCode: string | null;
  international: boolean;
  complianceOk: boolean;
  complianceBlocked: boolean;
  lateDocs: number;
  rfqs: { ref: string; state: string; dueOn: string; quotesReceived: number; awarded: boolean; updatedAt: Date }[];
  incidents: { ref: string; type: string; severity: string; state: string; updatedAt: Date }[];
  costsToReconcile: number;
}
export interface TaskFacts { requests: TaskRequestFacts[]; shipments: TaskShipmentFacts[] }

/** One task for one recipient. `path` is relative to Vector's public address. */
export interface VectorTask {
  taskId: string;
  recipient: string;
  type: TaskType;
  nature: TaskNature;
  objectRef: string;
  title: string;
  state: TaskState;
  dueOn: string | null;
  priority: TaskPriority;
  actions: TaskAction[];
  projectCode: string | null;
  path: string;
  version: string;
}

/** How a task that left the open list ended (its rows are kept 30 days, contract § 1). */
export interface TaskClosure { state: 'faite' | 'annulee'; result: TaskResult }

export const KEEP_CLOSED_DAYS = 30;

const INCIDENT_FR: Record<string, string> = {
  delay: 'retard', damage: 'avarie', loss: 'perte', shortage: 'manquant', customs_hold: 'blocage en douane', documents: 'écart documentaire', safety: 'sécurité', other: 'autre',
};
const NOT_BOOKED = new Set(['draft', 'planned']);
const ENDED = new Set(['closed', 'cancelled']);

const holders = (people: readonly TaskPerson[], right: Right) => people.filter((p) => can(p.roles, right));

/** The shipment's coordinator when they hold the right, else everyone who does. */
function assignees(people: readonly TaskPerson[], right: Right, coordinatorId: string | null): TaskPerson[] {
  const all = holders(people, right);
  const coord = coordinatorId ? all.filter((p) => p.userId === coordinatorId) : [];
  return coord.length ? coord : all;
}

const v = (d: Date, extra = '') => `${d.toISOString()}${extra ? `:${extra}` : ''}`;

/** Every open task of Vector, one per recipient. */
export function vectorTasks(facts: TaskFacts, people: readonly TaskPerson[]): VectorTask[] {
  const out: VectorTask[] = [];
  const push = (to: readonly TaskPerson[], t: Omit<VectorTask, 'recipient' | 'nature'>) => {
    for (const p of to) out.push({ ...t, recipient: p.key, nature: TASK_TYPE[t.type].nature });
  };

  for (const r of facts.requests) {
    if (r.state !== 'submitted') continue;
    push(holders(people, 'triage'), {
      taskId: `request:${r.ref}`, type: 'request_triage', objectRef: r.ref, title: `${r.ref} · ${r.title}`, state: 'a_faire', dueOn: r.neededOn,
      priority: r.urgency === 'normal' ? 'normale' : 'haute', actions: ['ouvrir', 'approuver', 'refuser'],
      projectCode: r.projectSource === 'keystone' ? r.projectCode : null, path: `/requests?sel=${r.ref}`, version: v(r.updatedAt, r.state),
    });
  }

  for (const s of facts.shipments) {
    if (ENDED.has(s.state)) continue;
    const base = { projectCode: s.projectCode };
    for (const q of s.rfqs) {
      if (q.state !== 'sent' || q.awarded || q.quotesReceived === 0) continue;
      push(assignees(people, 'quote', s.coordinatorId), {
        ...base, taskId: `rfq:${q.ref}`, type: 'rfq_award', objectRef: q.ref, title: `${q.ref} · ${s.ref} · ${s.title}`, state: 'a_faire', dueOn: q.dueOn,
        priority: 'normale', actions: ['ouvrir'], path: `/shipments/${s.ref}?tab=transport`, version: v(q.updatedAt, String(q.quotesReceived)),
      });
    }
    if (s.international && NOT_BOOKED.has(s.state) && !s.complianceOk)
      push(holders(people, 'comply'), {
        ...base, taskId: `compliance:${s.ref}`, type: 'compliance_clearance', objectRef: s.ref, title: `${s.ref} · ${s.title}`, state: 'a_faire', dueOn: s.etd,
        priority: s.complianceBlocked ? 'haute' : 'normale', actions: ['ouvrir'], path: `/shipments/${s.ref}?tab=documents`, version: v(s.updatedAt, s.state),
      });
    if (s.lateDocs > 0)
      push(assignees(people, 'track', s.coordinatorId), {
        ...base, taskId: `documents:${s.ref}`, type: 'documents_late', objectRef: s.ref,
        title: `${s.ref} · ${s.lateDocs} document${s.lateDocs > 1 ? 's' : ''} en retard`, state: 'a_faire', dueOn: null, priority: 'haute', actions: ['ouvrir'],
        path: `/shipments/${s.ref}?tab=documents`, version: v(s.updatedAt, String(s.lateDocs)),
      });
    for (const i of s.incidents) {
      if (i.state !== 'open' && i.state !== 'claimed') continue;
      push(assignees(people, 'track', s.coordinatorId), {
        ...base, taskId: `incident:${i.ref}`, type: 'incident_follow_up', objectRef: i.ref, title: `${i.ref} · ${INCIDENT_FR[i.type] ?? i.type} · ${s.ref}`,
        // A claim sent waits for the carrier's answer.
        state: i.state === 'claimed' ? 'en_attente' : 'a_faire', dueOn: null, priority: i.severity === 'minor' ? 'normale' : 'haute', actions: ['ouvrir'],
        path: `/shipments/${s.ref}?tab=incidents`, version: v(i.updatedAt, i.state),
      });
    }
    if (s.costsToReconcile > 0)
      push(holders(people, 'reconcile'), {
        ...base, taskId: `costs:${s.ref}`, type: 'cost_reconciliation', objectRef: s.ref,
        title: `${s.ref} · ${s.costsToReconcile} ligne${s.costsToReconcile > 1 ? 's' : ''} facturée${s.costsToReconcile > 1 ? 's' : ''} à rapprocher`,
        state: 'a_faire', dueOn: null, priority: 'normale', actions: ['ouvrir'], path: `/shipments/${s.ref}?tab=costs`, version: v(s.updatedAt, String(s.costsToReconcile)),
      });
  }
  return out;
}

/** How a task no longer open ended, from the state of its object (a task whose object is unknown is done). */
export function closureOf(taskId: string, facts: TaskFacts): TaskClosure {
  const [kind, ref] = [taskId.slice(0, taskId.indexOf(':')), taskId.slice(taskId.indexOf(':') + 1)];
  if (kind === 'request') {
    const r = facts.requests.find((x) => x.ref === ref);
    if (r?.state === 'accepted') return { state: 'faite', result: 'approuvee' };
    if (r?.state === 'rejected') return { state: 'faite', result: 'refusee' };
    return { state: 'annulee', result: null };
  }
  if (kind === 'rfq') {
    const s = facts.shipments.find((x) => x.rfqs.some((q) => q.ref === ref));
    const q = s?.rfqs.find((x) => x.ref === ref);
    return q?.awarded && s?.state !== 'cancelled' ? { state: 'faite', result: 'approuvee' } : { state: 'annulee', result: null };
  }
  const s = kind === 'incident' ? facts.shipments.find((x) => x.incidents.some((i) => i.ref === ref)) : facts.shipments.find((x) => x.ref === ref);
  return s?.state === 'cancelled' ? { state: 'annulee', result: null } : { state: 'faite', result: null };
}
