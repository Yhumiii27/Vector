// The projection of the published tasks on a fresh demonstration database: rewritten in the write transaction, kept 30 days
// once closed with the decision's result, left as it was when Clavis cannot be read.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishedTasks, shipmentRequests } from '@/server/db/schema';
import { testDatabase, type TestDatabase } from '@/test/db';
import { rebuildPublishedTasks } from './projection';

let t: TestDatabase;
beforeAll(async () => {
  t = await testDatabase();
});
afterAll(() => t.close());

const rowsOf = (taskId: string) => t.db.select().from(publishedTasks).where(eq(publishedTasks.taskId, taskId));

describe('published tasks', () => {
  it('a decided triage stays 30 days, approved, then goes', async () => {
    // The demonstration seed built the projection at the real instant; this test replays it from an empty one at fixed instants.
    await t.db.delete(publishedTasks);
    const n = await t.db.transaction((tx) => rebuildPublishedTasks(tx, new Date('2026-11-24T08:00:00Z')));
    expect(n).toBeGreaterThan(0);
    const [req] = await t.db.select().from(shipmentRequests).where(eq(shipmentRequests.state, 'submitted')).limit(1);
    const open = await rowsOf(`request:${req.ref}`);
    expect(open.length).toBe(2);
    expect(open.every((r) => r.state === 'a_faire' && r.result === null)).toBe(true);
    // A second run changes nothing: the rows keep their instant.
    await t.db.transaction((tx) => rebuildPublishedTasks(tx, new Date('2026-11-24T09:00:00Z')));
    expect((await rowsOf(`request:${req.ref}`)).map((r) => r.updatedAt.toISOString())).toEqual(open.map((r) => r.updatedAt.toISOString()));

    await t.db.update(shipmentRequests).set({ state: 'rejected', stateReason: 'Hors périmètre' }).where(eq(shipmentRequests.id, req.id));
    await t.db.transaction((tx) => rebuildPublishedTasks(tx, new Date('2026-11-25T08:00:00Z')));
    const done = await rowsOf(`request:${req.ref}`);
    expect(done.map((r) => [r.state, r.result, r.actions])).toEqual([['faite', 'refusee', ['ouvrir']], ['faite', 'refusee', ['ouvrir']]]);
    await t.db.transaction((tx) => rebuildPublishedTasks(tx, new Date('2026-12-30T08:00:00Z')));
    expect(await rowsOf(`request:${req.ref}`)).toEqual([]);
  });
  it('with sign-in through Clavis, an unreadable clavis.pub_acces leaves the projection as it was', async () => {
    const before = await t.db.$count(publishedTasks);
    process.env.VECTOR_AUTH = 'entra';
    try {
      expect(await t.db.transaction((tx) => rebuildPublishedTasks(tx))).toBeNull();
    } finally {
      process.env.VECTOR_AUTH = '';
    }
    expect(await t.db.$count(publishedTasks)).toBe(before);
  });
});
