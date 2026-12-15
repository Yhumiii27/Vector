// « My tasks »: Vector's own rows (the projection, built when the demonstration database is seeded) join the suite's, each
// counted once; a row of Vector that Matrix also gives is taken from the projection; a demonstration persona sees its own rows
// whatever Matrix answers; the projection key follows the sign-in mode.
import { baseCounts, rowProblems, type TaskRow } from '@norma/charte/ds/task-rules';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { users } from '@/server/db/schema';
import { testDatabase, type TestDatabase } from '@/test/db';
import { mergeTasks, ownTasksOf, recipientKey } from './tasks';

const row = (outil: string, id: string, maj: string, titre = 'Titre'): TaskRow => ({
  outil, tache_id: id, nature: 'tache', type: 'x', type_libelle: 'X', titre, personne_id: 'p', etat: 'a_faire', priorite: 'normale', actions: ['ouvrir'],
  decision_a_distance: false, sensible: false, lien: 'https://x.example/', version: '1', maj_le: maj,
});

let t: TestDatabase;
beforeAll(async () => {
  t = await testDatabase();
});
afterAll(() => t.close());

describe('tasks of the viewer', () => {
  it('a row of Vector is taken from the projection; the others are kept once', () => {
    const merged = mergeTasks(
      [row('vector', 'request:SR-2026-0071', '2026-12-01T00:00:00Z', 'From Matrix'), row('keystone', 'a:1', '2026-11-01T00:00:00Z'), row('keystone', 'a:1', '2026-11-02T00:00:00Z')],
      [row('vector', 'request:SR-2026-0071', '2026-11-01T00:00:00Z', 'Own')],
    );
    expect(merged).toHaveLength(2);
    expect(merged.find((r) => r.outil === 'vector')!.titre).toBe('Own');
  });

  it('the projection key: the account in demo mode, the Clavis person with sign-in', () => {
    expect(recipientKey('demo', 'u-1', null)).toBe('user:u-1');
    expect(recipientKey('entra', 'u-1', 'abc')).toBe('person:abc');
    expect(recipientKey('entra', 'u-1', null)).toBeNull();
  });

  it('a demonstration persona reads its own rows of the projection, shaped by the contract', async () => {
    const [u] = await t.db.select().from(users).where(eq(users.email, 'elise.garnier@demo.example'));
    expect(u).toBeTruthy();
    const own = await ownTasksOf({ userId: u.id, name: u.name, email: u.email, initials: 'EG', role: 'manager', roles: ['manager'], demo: true });
    expect(own.length).toBeGreaterThan(0);
    for (const r of own) expect(rowProblems(r), r.tache_id).toEqual([]);
    expect(own.every((r) => r.outil === 'vector')).toBe(true);
    expect(baseCounts(own).approvals).toBeGreaterThan(0);
  });
});
