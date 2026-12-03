import 'server-only';
// Projection of Vector's tasks and approvals (contract norma/contrats/taches-v1.md § 1, `taches_publiees`): computed by the pure
// rules of src/domain/tasks.ts from the shipping data, rewritten in the transaction of every write (src/server/shipping/write.ts
// `tx`, the API of the other tools) and by the job `tasks-projection` every 15 minutes (due dates, tracking, a role changed in
// Clavis). A row keeps its creation instant and its `updated_at` moves only when its content changes; a task that is no longer
// open stays 30 days as done or cancelled, then goes; a person no longer concerned loses the row.
// Recipients: in demo mode the demonstration personas (Vector accounts); with sign-in through Clavis the people whose access to
// Vector is open in clavis.pub_acces (read in a savepoint: an unreadable view leaves the projection as it was).
import { and, eq, inArray, sql } from 'drizzle-orm';
import { grantedRolesFromClavisAccess } from '@/domain/auth';
import { closureOf, KEEP_CLOSED_DAYS, TASK_TYPE, vectorTasks, type TaskFacts, type TaskPerson, type VectorTask } from '@/domain/tasks';
import { authMode } from '@/server/auth/config';
import { businessToday } from '@/server/clock';
import { getConfig } from '@/server/config';
import { wholeWorldIn } from '@/server/dal/world';
import { publishedTasks, users } from '@/server/db/schema';
import { DEMO_PERSONAS } from '@/server/db/seed/personas';
import type { Tx } from '@/server/db/types';
import { CLAVIS_ACCESS_VIEW } from '@/server/integrations/clavis/access';
import { log } from '@/server/log';

type Row = typeof publishedTasks.$inferSelect;

/** The people who may receive Vector's tasks, or null when Clavis cannot be read (the projection is then left as it is). */
export async function taskPeople(tx: Tx): Promise<TaskPerson[] | null> {
  const accounts = await tx.select({ id: users.id, oid: users.oid, email: users.email, active: users.active }).from(users);
  if (authMode() === 'demo')
    return DEMO_PERSONAS.flatMap((p) => {
      const u = accounts.find((a) => a.email === p.email && a.active);
      return u ? [{ key: `user:${u.id}`, personId: u.oid, userId: u.id, roles: [p.role] }] : [];
    });
  let rows: { personne_id: string; r: Record<string, unknown> | string }[];
  try {
    rows = await tx.transaction(async (sp) => {
      const res = (await sp.execute(sql.raw(`select v.personne_id::text as personne_id, to_jsonb(v) as r from ${CLAVIS_ACCESS_VIEW} v where v.application = 'vector'`))) as unknown as { rows: typeof rows };
      return res.rows;
    });
  } catch (e) {
    log.warn('Tasks projection: clavis.pub_acces not read, projection left as it was', { error: e instanceof Error ? e.message : String(e) });
    return null;
  }
  const byOid = new Map(accounts.filter((a) => a.oid && a.active).map((a) => [a.oid!, a.id]));
  return rows.flatMap((x) => {
    const roles = grantedRolesFromClavisAccess(typeof x.r === 'string' ? JSON.parse(x.r) : x.r);
    return roles.length && /^[0-9a-f-]{36}$/.test(x.personne_id) ? [{ key: `person:${x.personne_id}`, personId: x.personne_id, userId: byOid.get(x.personne_id) ?? null, roles }] : [];
  });
}

/** The facts the task rules read, from the whole shipping data (system read, in the transaction). */
export async function taskFacts(tx: Tx, today: string): Promise<TaskFacts> {
  const w = await wholeWorldIn(tx, today);
  return {
    requests: w.requests.map((r) => ({ ref: r.ref, title: r.title, state: r.state, urgency: r.urgency, neededOn: r.neededOn, projectCode: r.projectCode, projectSource: r.projectSource, updatedAt: r.updatedAt })),
    shipments: w.shipments.map((v) => ({
      ref: v.s.ref, title: v.s.title, state: v.s.state, coordinatorId: v.s.coordinatorId, etd: v.s.etd, updatedAt: v.s.updatedAt,
      projectCode: v.requests.filter((r) => r.projectSource === 'keystone' && r.projectCode).map((r) => r.projectCode!).sort()[0] ?? null,
      international: v.international, complianceOk: v.complianceOk, complianceBlocked: v.compliance.some((c) => c.state === 'blocked'), lateDocs: v.lateDocs,
      rfqs: v.rfqs.map((q) => ({ ref: q.ref, state: q.state, dueOn: q.dueOn, quotesReceived: q.quotes.filter((x) => x.state === 'received').length, awarded: q.quotes.some((x) => x.state === 'awarded'), updatedAt: q.updatedAt })),
      incidents: v.incidents.map((i) => ({ ref: i.ref, type: i.type, severity: i.severity, state: i.state, updatedAt: i.updatedAt })),
      costsToReconcile: v.costs.filter((c) => c.invoiced != null && !c.reconciled).length,
    })),
  };
}

const sameContent = (a: Row, b: VectorTask, link: string, personId: string | null) =>
  a.title === b.title && a.state === b.state && a.result === null && a.dueOn === b.dueOn && a.priority === b.priority && a.version === b.version &&
  a.link === link && a.personId === personId && a.actions.join() === b.actions.join() && a.projectCode === b.projectCode;

/** Rewrites the projection in the caller's transaction. Returns the number of open rows, or null when left as it was. */
export async function rebuildPublishedTasks(tx: Tx, now: Date = new Date()): Promise<number | null> {
  const people = await taskPeople(tx);
  if (!people) return null;
  const facts = await taskFacts(tx, await businessToday(tx));
  const tasks = vectorTasks(facts, people);
  const personOf = new Map(people.map((p) => [p.key, p.personId]));
  const base = getConfig().publicUrl.replace(/\/+$/, '');
  const current = new Map((await tx.select().from(publishedTasks)).map((r) => [`${r.taskId}\u0000${r.recipient}`, r]));
  const open = new Set<string>();
  const openTasks = new Set(tasks.map((t) => t.taskId));
  for (const t of tasks) {
    const key = `${t.taskId}\u0000${t.recipient}`;
    if (open.has(key)) continue;
    open.add(key);
    const link = `${base}${t.path}`;
    const personId = personOf.get(t.recipient) ?? null;
    const prev = current.get(key);
    if (prev && sameContent(prev, t, link, personId)) continue;
    const values = {
      personId, nature: t.nature, type: t.type, typeLabel: TASK_TYPE[t.type].fr, typeLabelEn: TASK_TYPE[t.type].en, objectRef: t.objectRef, title: t.title,
      state: t.state, result: null, dueOn: t.dueOn, priority: t.priority, actions: t.actions, projectCode: t.projectCode, link, version: t.version, updatedAt: now,
    };
    if (prev) await tx.update(publishedTasks).set(values).where(and(eq(publishedTasks.taskId, t.taskId), eq(publishedTasks.recipient, t.recipient)));
    else await tx.insert(publishedTasks).values({ ...values, taskId: t.taskId, recipient: t.recipient, createdAt: now });
  }
  const purgeBefore = now.getTime() - KEEP_CLOSED_DAYS * 86_400_000;
  const drop: Row[] = [];
  for (const [key, r] of current) {
    if (open.has(key)) continue;
    const closed = r.state === 'faite' || r.state === 'annulee';
    if (closed) {
      if (r.updatedAt.getTime() < purgeBefore) drop.push(r);
    } else if (openTasks.has(r.taskId)) drop.push(r); // still open, for other people: no longer this person's
    else {
      const c = closureOf(r.taskId, facts);
      await tx.update(publishedTasks).set({ state: c.state, result: r.nature === 'approbation' ? c.result : null, actions: ['ouvrir'], updatedAt: now })
        .where(and(eq(publishedTasks.taskId, r.taskId), eq(publishedTasks.recipient, r.recipient)));
    }
  }
  for (const r of drop) await tx.delete(publishedTasks).where(and(eq(publishedTasks.taskId, r.taskId), eq(publishedTasks.recipient, r.recipient)));
  return open.size;
}

/** The open rows of the projection for some recipients (tests, the screens of later lots). */
export const rowsFor = (tx: Tx, recipients: string[]) => tx.select().from(publishedTasks).where(inArray(publishedTasks.recipient, recipients));
