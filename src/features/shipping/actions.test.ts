// The Server Functions on a fresh demonstration database: rights checked server-side, the shipment state machine applied again,
// the database constraints, the audit trail written in the same transaction.
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RoleKey } from '@/config/roles';
import { auditEntries, complianceChecks, milestones, packages, shipmentRequests, shipments } from '@/server/db/schema';
import { testDatabase, type TestDatabase } from '@/test/db';

let t: TestDatabase;
let as: { role: RoleKey; userId: string; name: string } = { role: 'manager', userId: '', name: 'Élise Garnier' };

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/session', () => ({
  getViewer: async () => ({ userId: as.userId, name: as.name, email: 'x@demo.example', initials: 'XX', role: as.role, roles: [as.role], demo: true }),
}));

const fd = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};

beforeAll(async () => {
  t = await testDatabase();
  const { users } = await import('@/server/db/schema');
  const rows = await t.db.select().from(users);
  const by = (n: string) => rows.find((u) => u.name === n)!.id;
  as = { role: 'manager', userId: by('Élise Garnier'), name: 'Élise Garnier' };
  (globalThis as Record<string, unknown>).__ids = { requester: by('Sarah Roux'), manager: by('Élise Garnier') };
});
afterAll(() => t.close());

describe('requests and shipments', () => {
  it('a requester creates a request; only the shipping team accepts it into a new shipment', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'requester', userId: ids.requester, name: 'Sarah Roux' };
    const spare = {
      origin: 'spare_part', title: 'Filtres de rechange', description: 'Deux cartons', fromSite: 'magasin-pieces', toSite: 'mine-savane',
      readyOn: '2026-11-25', neededOn: '2026-12-05', urgency: 'urgent', dangerousGoods: 'no', submit: 'on', orderRef: 'CMD-CI-1201',
    };
    // D-3: a spare part comes from a Modulus offer and carries a chrono project number, never a Keystone project.
    expect(await A.createRequestAction(null, fd({ ...spare, costCode: 'sav-pieces' }))).toEqual({ ok: false, error: 'A spare part comes from a Modulus offer: the deal number (AF-…) is required' });
    expect(await A.createRequestAction(null, fd({ ...spare, modulusDeal: 'af-2026-0040', chronoNumber: 'SMS-79' }))).toEqual({ ok: false, error: 'Project number: three capitals, a dash and the chrono number (ABC-123)' });
    expect(await A.createRequestAction(null, fd({ ...spare, modulusDeal: 'AF-2026-0040', chronoNumber: 'SMS-079', projectCode: 'QFR-015' }))).toEqual({ ok: false, error: 'A spare part has no Keystone project: give its chrono number instead' });
    const r = await A.createRequestAction(null, fd({ ...spare, modulusDeal: 'af-2026-0040', modulusOffer: 'b', chronoNumber: 'sms-079' }));
    expect(r).toEqual({ ok: true });
    const [req] = await t.db.select().from(shipmentRequests).where(eq(shipmentRequests.title, 'Filtres de rechange'));
    expect(req).toMatchObject({
      ref: 'SR-2026-0075', state: 'submitted', projectCode: 'SMS-079', projectSource: 'chrono', modulusDealRef: 'AF-2026-0040', modulusOfferLetter: 'B',
      costCode: null, orderRef: 'CMD-CI-1201', fromCountry: 'FR', toCountry: 'CI',
    });
    expect(await A.acceptRequestAction(null, fd({ ref: req.ref, mode: 'express' }))).toEqual({ ok: false, error: 'You do not have the right to do this' });

    as = { role: 'coordinator', userId: ids.manager, name: 'Hugo Leclerc' };
    expect(await A.acceptRequestAction(null, fd({ ref: req.ref, mode: 'express' }))).toEqual({ ok: true });
    const [s] = await t.db.select().from(shipments).where(eq(shipments.ref, 'SH-2026-0115'));
    expect(s).toMatchObject({ state: 'draft', mode: 'express', toSite: 'mine-savane' });
    expect(await t.db.$count(auditEntries, eq(auditEntries.objectRef, 'SH-2026-0115'))).toBeGreaterThan(0);
  });

  it('the state machine refuses what is missing, then lets the shipment through once complete', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'manager', userId: ids.manager, name: 'Élise Garnier' };
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'plan' }))).toEqual({ ok: false, error: 'The Incoterm is required' });
    expect(await A.updateShipmentAction(null, fd({ ref: 'SH-2026-0115', title: 'Filtres de rechange', mode: 'express', freightType: 'parcel', incoterm: 'DAP', incotermPlace: 'Mine de la Savane', payment: 'open_account', insurance: 'policy' }))).toEqual({ ok: true });
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'plan' }))).toEqual({ ok: false, error: 'At least one package is required' });
    expect(await A.addPackageAction(null, fd({ ref: 'SH-2026-0115', type: 'box', lengthCm: '60', widthCm: '40', heightCm: '40', grossKg: '12', netKg: '15', description: 'Carton' }))).toEqual({ ok: false, error: 'The net weight is above the gross weight' });
    expect(await A.addPackageAction(null, fd({ ref: 'SH-2026-0115', type: 'box', lengthCm: '60', widthCm: '40', heightCm: '40', grossKg: '15', netKg: '12', description: 'Carton', lineDescription: 'Filtres', lineQuantity: '10', hsCode: '84212300', originCountry: 'FR', unitValue: '40' }))).toEqual({ ok: true });
    expect(await t.db.$count(packages)).toBeGreaterThan(0);
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'plan' }))).toEqual({ ok: true });
    // Booking needs the packing list, an award and a booking.
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'book' }))).toEqual({ ok: false, error: 'The packing list is not validated' });
    expect(await A.validatePackingAction('SH-2026-0115')).toEqual({ ok: true });
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'cancel' }))).toEqual({ ok: false, error: 'A reason is required' });
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'hold', reason: 'Attente du client' }))).toEqual({ ok: true });
    const [held] = await t.db.select().from(shipments).where(eq(shipments.ref, 'SH-2026-0115'));
    expect(held).toMatchObject({ state: 'on_hold', previousState: 'planned', stateReason: 'Attente du client' });
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0115', transition: 'resume' }))).toEqual({ ok: true });
  });

  it('D-2: a purchase-order pick-up only under a purchase Incoterm of group E or F', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'requester', userId: ids.requester, name: 'Sarah Roux' };
    const po = {
      origin: 'purchase_order', title: 'Enlèvement de brides', description: 'Une palette', projectCode: 'QFR-015', orderRef: 'CA-26-05001', fromSite: 'fournisseur-orion',
      toSite: 'atelier-nord', readyOn: '2026-11-26', neededOn: '2026-12-03', urgency: 'normal', dangerousGoods: 'no',
    };
    expect(await A.createRequestAction(null, fd({ ...po, incoterm: 'DAP' }))).toEqual({ ok: false, error: 'The supplier delivers under this Incoterm: Vector picks up only EXW, FCA, FAS or FOB purchases' });
    expect(await A.createRequestAction(null, fd({ ...po, modulusDeal: 'AF-2026-0040', incoterm: 'FCA' }))).toEqual({ ok: false, error: 'Only a spare part refers to a Modulus offer' });
    expect(await A.createRequestAction(null, fd({ ...po, incoterm: 'FCA' }))).toEqual({ ok: true });
    const [req] = await t.db.select().from(shipmentRequests).where(eq(shipmentRequests.title, 'Enlèvement de brides'));
    expect(req).toMatchObject({ projectCode: 'QFR-015', projectSource: 'keystone', state: 'draft' });
  });

  it('a refused transition keeps nothing: no actual date, no proof of delivery, no milestone, no audit row', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'manager', userId: ids.manager, name: 'Élise Garnier' };
    const [before] = await t.db.select().from(shipments).where(eq(shipments.ref, 'SH-2026-0110'));
    const audits = await t.db.$count(auditEntries, eq(auditEntries.objectRef, 'SH-2026-0110'));
    const marks = await t.db.$count(milestones, eq(milestones.shipmentId, before.id));
    // The delivery date and the signatory are given, the proof of delivery is not: the rules (read in the same transaction,
    // after the date was written) refuse, and the whole transaction is rolled back.
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0110', transition: 'deliver', date: '2026-11-22', podSignedBy: 'Paul Morel', deliveryReserves: 'Caisse abîmée' })))
      .toEqual({ ok: false, error: 'The proof of delivery is missing' });
    const [after] = await t.db.select().from(shipments).where(eq(shipments.ref, 'SH-2026-0110'));
    expect(after).toMatchObject({ state: before.state, deliveredOn: before.deliveredOn, podSignedBy: before.podSignedBy, deliveryReserves: before.deliveryReserves, podCodexRef: before.podCodexRef });
    expect(await t.db.$count(auditEntries, eq(auditEntries.objectRef, 'SH-2026-0110'))).toBe(audits);
    expect(await t.db.$count(milestones, eq(milestones.shipmentId, before.id))).toBe(marks);
  });

  it('D-9: an "ok" sanctions screening older than six months no longer clears the checklist and blocks the booking', async () => {
    const { shipmentViewIn } = await import('@/server/dal/world');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    const viewer = { userId: ids.manager, name: 'Élise Garnier', email: 'x@demo.example', initials: 'EG', role: 'manager' as const, roles: ['manager' as const], demo: true };
    const today = '2026-12-01';
    const [s] = await t.db.select().from(shipments).where(eq(shipments.ref, 'SH-2026-0114'));
    const fresh = await shipmentViewIn(t.db, viewer, today, 'SH-2026-0114');
    expect(fresh).toMatchObject({ complianceOk: true, screeningExpired: false, facts: { complianceCleared: true, screeningExpired: false } });
    const D9 = 'The sanctions screening is more than six months old: screen the consignee again (D-9)';
    expect(fresh!.nextBlockers).not.toContain(D9);
    // The screening was recorded seven months ago.
    await t.db.update(complianceChecks).set({ at: new Date('2026-05-01T09:00:00Z') }).where(and(eq(complianceChecks.shipmentId, s.id), eq(complianceChecks.check, 'screening')));
    const old = await shipmentViewIn(t.db, viewer, today, 'SH-2026-0114');
    expect(old).toMatchObject({ complianceOk: false, screeningExpired: true, facts: { complianceCleared: false, screeningExpired: true } });
    expect(old!.nextBlockers).toEqual(expect.arrayContaining([D9, 'The export compliance checklist is not cleared']));
    // Screened again: cleared.
    await t.db.update(complianceChecks).set({ at: new Date('2026-11-30T09:00:00Z') }).where(and(eq(complianceChecks.shipmentId, s.id), eq(complianceChecks.check, 'screening')));
    expect(await shipmentViewIn(t.db, viewer, today, 'SH-2026-0114')).toMatchObject({ complianceOk: true, screeningExpired: false });
  });

  it('DK-3: a spare part’s chrono number is checked against Keystone’s reserved numbers (off | simulation | views)', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'requester', userId: ids.requester, name: 'Sarah Roux' };
    const spare = {
      origin: 'spare_part', title: 'Joints de rechange', description: 'Un carton', fromSite: 'magasin-pieces', toSite: 'mine-savane', modulusDeal: 'AF-2026-0042',
      readyOn: '2026-11-25', neededOn: '2026-12-05', urgency: 'normal', dangerousGoods: 'no', orderRef: 'CMD-CI-1202',
    };
    // simulation: the demo data set's reserved numbers.
    vi.stubEnv('VECTOR_KEYSTONE_CHRONO', 'simulation');
    expect(await A.createRequestAction(null, fd({ ...spare, chronoNumber: 'XYZ-901' }))).toEqual({ ok: false, error: 'This number is not reserved in Keystone’s project chrono: reserve it first (DK-3)' });
    expect(await A.createRequestAction(null, fd({ ...spare, chronoNumber: 'MCC-080' }))).toEqual({ ok: true });
    // views, the view not readable (no keystone schema on this database): a clear refusal, nothing written.
    vi.stubEnv('VECTOR_KEYSTONE_CHRONO', 'views');
    const count = await t.db.$count(shipmentRequests);
    expect(await A.createRequestAction(null, fd({ ...spare, chronoNumber: 'MCC-081' }))).toEqual({
      ok: false, error: 'Keystone’s project chrono is unavailable (source unavailable): the number cannot be checked, try again later',
    });
    expect(await t.db.$count(shipmentRequests)).toBe(count);
    // views, Keystone's publication readable by vector_app (made here as on the shared server).
    const admin = new pg.Client({ connectionString: t.url });
    await admin.connect();
    try {
      await admin.query(`create schema keystone;
        create table keystone.reservations (number text, code text, client_code3 text, client_name text, tool text, reference text, purpose text, reserved_at timestamptz);
        create view keystone.pub_numeros_projets as select number as numero, code, client_code3, client_name as client, tool as outil, reference, purpose as objet, reserved_at as reserve_le from keystone.reservations;
        insert into keystone.reservations values ('#082', 'MCC-082', 'MCC', 'Mine Cerro Azul (fictive)', 'modulus', 'AF-2026-0042', 'Pièces', now());
        grant usage on schema keystone to ${t.role}; grant select on keystone.pub_numeros_projets to ${t.role};`);
    } finally {
      await admin.end();
    }
    expect(await A.createRequestAction(null, fd({ ...spare, chronoNumber: 'MCC-083' }))).toEqual({ ok: false, error: 'This number is not reserved in Keystone’s project chrono: reserve it first (DK-3)' });
    expect(await A.createRequestAction(null, fd({ ...spare, chronoNumber: 'MCC-082' }))).toEqual({ ok: true });
    // off (default): the format alone, as before.
    vi.stubEnv('VECTOR_KEYSTONE_CHRONO', 'off');
    expect(await A.createRequestAction(null, fd({ ...spare, chronoNumber: 'XYZ-902' }))).toEqual({ ok: true });
    vi.unstubAllEnvs();
  });

  it('T-4: the requester confirms the reception of a shipment without a Keystone project, never of a project shipment', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'requester', userId: ids.requester, name: 'Sarah Roux' };
    // SH-2026-0110 (internal transfer, arrived): reception in Vector.
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0110', transition: 'deliver', date: '2026-11-23', podCodexRef: 'POD-DEMO-0110', podSignedBy: 'Sarah Roux' }))).toEqual({ ok: true });
    const [s] = await t.db.select().from(shipments).where(eq(shipments.ref, 'SH-2026-0110'));
    expect(s).toMatchObject({ state: 'delivered', deliveredOn: '2026-11-23', podCodexRef: 'POD-DEMO-0110' });
    // One audit row with the facts written in the same transaction.
    const rows = await t.db.select().from(auditEntries).where(eq(auditEntries.objectRef, 'SH-2026-0110'));
    expect(rows.some((r) => /Arrived → Delivered.*actual date 2026-11-23 · POD POD-DEMO-0110 · signed by Sarah Roux/.test(String(r.change)))).toBe(true);
    // SH-2026-0103 (WSA-044): reception in Keystone; and a requester never moves a shipment otherwise.
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0103', transition: 'deliver', podCodexRef: 'POD-X' }))).toEqual({ ok: false, error: 'The reception of a project shipment is recorded in Keystone' });
    expect(await A.transitionAction(null, fd({ ref: 'SH-2026-0110', transition: 'close' }))).toEqual({ ok: false, error: 'You do not have the right to do this' });
  });

  it('a requester cannot see another person’s shipment, a reader cannot track', async () => {
    const A = await import('./actions');
    as = { role: 'requester', userId: '00000000-0000-4000-8000-000000000000', name: 'Personne' };
    expect(await A.reportIncidentAction(null, fd({ ref: 'SH-2026-0103', type: 'delay', severity: 'minor', occurredOn: '2026-11-20', description: 'Test de visibilité' }))).toEqual({ ok: false, error: 'Shipment not found' });
    as = { role: 'reader', userId: '00000000-0000-4000-8000-000000000000', name: 'Lecteur' };
    expect(await A.setMilestoneAction(null, fd({ ref: 'SH-2026-0103', code: 'arrived', plannedOn: '2026-12-10' }))).toEqual({ ok: false, error: 'You do not have the right to do this' });
  });

  it('the database refuses a malformed MRN even if the form let it through', async () => {
    const A = await import('./actions');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    as = { role: 'manager', userId: ids.manager, name: 'Élise Garnier' };
    const r = await A.saveCustomsAction(null, fd({ ref: 'SH-2026-0104', procedure: 'export', mrn: '12345' }));
    expect(r.ok).toBe(false);
  });

  it('an award above the threshold needs the shipping manager; the cheapest needs no reason', async () => {
    const A = await import('./actions');
    const { quotes, rfqs } = await import('@/server/db/schema');
    const ids = (globalThis as unknown as { __ids: Record<string, string> }).__ids;
    const [rfq] = await t.db.select().from(rfqs).where(eq(rfqs.ref, 'RFQ-2026-0105'));
    const qs = (await t.db.select().from(quotes).where(eq(quotes.rfqId, rfq.id))).sort((a, b) => a.amount - b.amount);
    as = { role: 'coordinator', userId: ids.manager, name: 'Hugo Leclerc' };
    expect(await A.awardQuoteAction(null, fd({ quote: qs[1].id }))).toEqual({ ok: false, error: 'A reason is required when the cheapest quote is not chosen' });
    expect(await A.awardQuoteAction(null, fd({ quote: qs[0].id }))).toEqual({ ok: true });
    const [won] = await t.db.select().from(quotes).where(eq(quotes.id, qs[0].id));
    expect(won.state).toBe('awarded');
  });
});
