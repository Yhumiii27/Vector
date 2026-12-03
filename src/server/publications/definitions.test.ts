// The reference queries of Vector's publications run on the demonstration database, start with the R-158 v1 columns and never
// publish a value, a price or a cost (except pub_couts_expeditions, for Finance).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase, type TestDatabase } from '@/test/db';
import { PUB_TACHES_COLUMNS, rowProblems } from '@norma/charte/ds/task-rules';
import { DEMO_PERSONAS } from '@/server/db/seed/personas';
import { rebuildPublishedTasks } from '@/server/tasks/projection';
import { PUBLICATIONS, R158_COLUMNS } from './definitions';

let t: TestDatabase;
beforeAll(async () => {
  t = await testDatabase();
  // The demonstration personas get a Clavis id (as after a sign-in through Clavis), then the projection is rewritten.
  for (const [n, p] of DEMO_PERSONAS.entries())
    await t.handle.pool.query(`update vector.users set oid = $1 where email = $2`, [`00000000-0000-4000-8000-0000000000${String(n + 1).padStart(2, '0')}`, p.email]);
  await t.db.transaction((tx) => rebuildPublishedTasks(tx));
});
afterAll(() => t.close());

describe('publications', () => {
  it('every reference query runs', async () => {
    for (const [name, q] of Object.entries(PUBLICATIONS)) {
      const r = await t.handle.pool.query(q);
      expect(r.rows.length, name).toBeGreaterThan(0);
    }
  });
  it('pub_expeditions keeps the R-158 v1 contract and its statuses', async () => {
    const r = await t.handle.pool.query(PUBLICATIONS.pub_expeditions);
    expect(r.fields.map((f) => f.name).slice(0, R158_COLUMNS.length)).toEqual([...R158_COLUMNS]);
    const statuses = new Set(r.rows.map((x) => x.statut));
    for (const s of statuses) expect(['draft', 'prepared', 'picked_up', 'in_transit', 'arrived', 'received', 'closed']).toContain(s);
    const held = r.rows.find((x) => x.vector_ref === 'SH-2026-0108');
    expect(held).toMatchObject({ statut: 'in_transit', statut_vector: 'on_hold' });
    expect(r.rows.find((x) => x.vector_ref === 'SH-2026-0101').expedition_ref).toBe('EXP-01');
  });
  it('pub_taches keeps the contract taches-v1, one row per recipient known to Clavis', async () => {
    const r = await t.handle.pool.query(PUBLICATIONS.pub_taches);
    expect(r.fields.map((f) => f.name)).toEqual([...PUB_TACHES_COLUMNS]);
    for (const row of r.rows) {
      const shaped = { ...row, personne_id: String(row.personne_id), echeance: row.echeance ? new Date(row.echeance).toISOString().slice(0, 10) : null, maj_le: new Date(row.maj_le).toISOString() };
      expect(rowProblems(shaped), row.tache_id).toEqual([]);
      expect(row.lien).toMatch(/^http:\/\/localhost:3900\//);
      expect(row.titre).not.toMatch(/€|EUR|USD|[0-9]+[.,][0-9]{2}/);
    }
    const types = new Set(r.rows.map((x) => x.type));
    for (const ty of ['request_triage', 'compliance_clearance', 'incident_follow_up']) expect(types, ty).toContain(ty);
    // A triage is an approval of the manager and the coordinator, never of the requester.
    const triage = r.rows.filter((x) => x.type === 'request_triage');
    expect(triage.every((x) => x.nature === 'approbation' && x.decision_a_distance === false && x.sensible === false)).toBe(true);
    expect(new Set(triage.map((x) => x.personne_id))).toEqual(new Set(['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']));
    // A person without a Clavis id is not published.
    await t.handle.pool.query(`update vector.users set oid = null where email = $1`, [DEMO_PERSONAS[0].email]);
    await t.db.transaction((tx) => rebuildPublishedTasks(tx));
    const after = await t.handle.pool.query(PUBLICATIONS.pub_taches);
    expect(after.rows.some((x) => x.personne_id === '00000000-0000-4000-8000-000000000001')).toBe(false);
  });
  it('no value, price or contact leaves through the non-financial views', async () => {
    for (const name of ['pub_expeditions', 'pub_colis', 'pub_demandes', 'pub_taches'] as const) {
      const r = await t.handle.pool.query(PUBLICATIONS[name]);
      for (const f of r.fields) expect(f.name, name).not.toMatch(/valeur|prix|montant|^cote$|facture|value|price|amount|email|contact/);
    }
  });
});
