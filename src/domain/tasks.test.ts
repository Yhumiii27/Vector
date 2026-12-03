// The tasks Vector publishes (contract taches-v1): who receives what, from the queues Vector already has.
import { describe, expect, it } from 'vitest';
import { closureOf, TASK_TYPE, vectorTasks, type TaskFacts, type TaskPerson, type TaskShipmentFacts } from './tasks';

const at = new Date('2026-11-20T08:00:00Z');
const people: TaskPerson[] = [
  { key: 'user:00000000-0000-4000-8000-000000000001', personId: null, userId: 'u-manager', roles: ['manager'] },
  { key: 'user:00000000-0000-4000-8000-000000000002', personId: null, userId: 'u-coord', roles: ['coordinator'] },
  { key: 'user:00000000-0000-4000-8000-000000000003', personId: null, userId: 'u-comp', roles: ['compliance'] },
  { key: 'user:00000000-0000-4000-8000-000000000004', personId: null, userId: 'u-fin', roles: ['finance'] },
  { key: 'user:00000000-0000-4000-8000-000000000005', personId: null, userId: 'u-req', roles: ['requester'] },
];
const ship = (o: Partial<TaskShipmentFacts> = {}): TaskShipmentFacts => ({
  ref: 'SH-2026-0101', title: 'Broyeur', state: 'planned', coordinatorId: null, etd: '2026-12-01', updatedAt: at, projectCode: 'QFR-015', international: true,
  complianceOk: true, complianceBlocked: false, lateDocs: 0, rfqs: [], incidents: [], costsToReconcile: 0, ...o,
});
const facts = (o: Partial<TaskFacts> = {}): TaskFacts => ({ requests: [], shipments: [], ...o });
const who = (ts: ReturnType<typeof vectorTasks>, id: string) => ts.filter((t) => t.taskId === id).map((t) => t.recipient.slice(-1)).sort();

describe('vectorTasks', () => {
  it('a submitted request is an approval for everyone who triages', () => {
    const ts = vectorTasks(facts({ requests: [
      { ref: 'SR-2026-0070', title: 'Filtres', state: 'submitted', urgency: 'urgent', neededOn: '2026-12-05', projectCode: 'SMS-079', projectSource: 'chrono', updatedAt: at },
      { ref: 'SR-2026-0071', title: 'Brouillon', state: 'draft', urgency: 'normal', neededOn: '2026-12-05', projectCode: 'QFR-015', projectSource: 'keystone', updatedAt: at },
    ] }), people);
    expect(who(ts, 'request:SR-2026-0070')).toEqual(['1', '2']);
    const t = ts.find((x) => x.taskId === 'request:SR-2026-0070')!;
    // A spare part's chrono number is not a Keystone project.
    expect(t).toMatchObject({ nature: 'approbation', type: 'request_triage', priority: 'haute', dueOn: '2026-12-05', projectCode: null, actions: ['ouvrir', 'approuver', 'refuser'], path: '/requests?sel=SR-2026-0070' });
    expect(ts.some((x) => x.taskId === 'request:SR-2026-0071')).toBe(false);
  });
  it("a shipment's task goes to its coordinator when they hold the right, else to the queue", () => {
    const rfq = { ref: 'RFQ-2026-0030', state: 'sent', dueOn: '2026-11-25', quotesReceived: 2, awarded: false, updatedAt: at };
    expect(who(vectorTasks(facts({ shipments: [ship({ coordinatorId: 'u-coord', rfqs: [rfq] })] }), people), 'rfq:RFQ-2026-0030')).toEqual(['2']);
    expect(who(vectorTasks(facts({ shipments: [ship({ coordinatorId: 'u-req', rfqs: [rfq] })] }), people), 'rfq:RFQ-2026-0030')).toEqual(['1', '2']);
    expect(vectorTasks(facts({ shipments: [ship({ rfqs: [{ ...rfq, quotesReceived: 0 }] })] }), people)).toEqual([]);
    expect(vectorTasks(facts({ shipments: [ship({ rfqs: [{ ...rfq, awarded: true }] })] }), people)).toEqual([]);
  });
  it('compliance to clear before booking, late documents, incidents and costs to reconcile', () => {
    const ts = vectorTasks(facts({ shipments: [ship({
      complianceOk: false, complianceBlocked: true, lateDocs: 2, costsToReconcile: 1,
      incidents: [{ ref: 'INC-2026-0004', type: 'damage', severity: 'major', state: 'claimed', updatedAt: at }, { ref: 'INC-2026-0005', type: 'delay', severity: 'minor', state: 'closed', updatedAt: at }],
    })] }), people);
    expect(who(ts, 'compliance:SH-2026-0101')).toEqual(['1', '3']);
    expect(ts.find((x) => x.taskId === 'compliance:SH-2026-0101')).toMatchObject({ nature: 'tache', priority: 'haute', dueOn: '2026-12-01' });
    expect(who(ts, 'documents:SH-2026-0101')).toEqual(['1', '2']);
    expect(ts.find((x) => x.taskId === 'incident:INC-2026-0004')).toMatchObject({ state: 'en_attente', priority: 'haute', title: 'INC-2026-0004 · avarie · SH-2026-0101' });
    expect(ts.some((x) => x.taskId === 'incident:INC-2026-0005')).toBe(false);
    expect(who(ts, 'costs:SH-2026-0101')).toEqual(['1', '4']);
    // Neutral titles: never an amount, a value or a currency.
    for (const t of ts) expect(t.title).not.toMatch(/[0-9]+[.,][0-9]{2}|€|EUR|USD/);
    // Once booked, compliance no longer waits; a domestic shipment has none.
    expect(vectorTasks(facts({ shipments: [ship({ complianceOk: false, state: 'booked' })] }), people)).toEqual([]);
    expect(vectorTasks(facts({ shipments: [ship({ complianceOk: false, international: false })] }), people)).toEqual([]);
    expect(vectorTasks(facts({ shipments: [ship({ lateDocs: 3, state: 'cancelled' })] }), people)).toEqual([]);
  });
  it('every type has its labels and a right', () => {
    for (const d of Object.values(TASK_TYPE)) expect(d.fr && d.en && d.right).toBeTruthy();
  });
});

describe('closureOf', () => {
  const f = facts({
    requests: [
      { ref: 'SR-2026-0001', title: 'a', state: 'accepted', urgency: 'normal', neededOn: '2026-12-01', projectCode: null, projectSource: null, updatedAt: at },
      { ref: 'SR-2026-0002', title: 'b', state: 'rejected', urgency: 'normal', neededOn: '2026-12-01', projectCode: null, projectSource: null, updatedAt: at },
      { ref: 'SR-2026-0003', title: 'c', state: 'cancelled', urgency: 'normal', neededOn: '2026-12-01', projectCode: null, projectSource: null, updatedAt: at },
    ],
    shipments: [ship({ rfqs: [{ ref: 'RFQ-2026-0001', state: 'closed', dueOn: '2026-11-01', quotesReceived: 0, awarded: true, updatedAt: at }] }), ship({ ref: 'SH-2026-0102', state: 'cancelled' })],
  });
  it('tells how a task ended', () => {
    expect(closureOf('request:SR-2026-0001', f)).toEqual({ state: 'faite', result: 'approuvee' });
    expect(closureOf('request:SR-2026-0002', f)).toEqual({ state: 'faite', result: 'refusee' });
    expect(closureOf('request:SR-2026-0003', f)).toEqual({ state: 'annulee', result: null });
    expect(closureOf('rfq:RFQ-2026-0001', f)).toEqual({ state: 'faite', result: 'approuvee' });
    expect(closureOf('documents:SH-2026-0101', f)).toEqual({ state: 'faite', result: null });
    expect(closureOf('compliance:SH-2026-0102', f)).toEqual({ state: 'annulee', result: null });
  });
});
