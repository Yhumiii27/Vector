// POST /api/v1/shipment-requests on a fresh demonstration database (DV-1): authentication, creation, replay, refusals, audit.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signatureOf } from '@/domain/api';
import { API_BODY as BODY } from '@/test/api-fixtures';
import { apiCalls, auditEntries, shipmentRequests, users } from '@/server/db/schema';
import { testDatabase, type TestDatabase } from '@/test/db';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/session', () => ({ getViewer: async () => { throw new Error('no session in the API'); } }));

const TOKEN = 'tok-modulus-0123456789';
const SECRET = 'sec-modulus-0123456789abcdef';
let t: TestDatabase;

beforeAll(async () => {
  t = await testDatabase();
});
afterAll(() => t.close());

const call = async (body: unknown, h: Record<string, string> = {}) => {
  const { POST } = await import('./route');
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return POST(new Request('http://vector.test/api/v1/shipment-requests', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: raw }));
};
const bearer = { Authorization: `Bearer ${TOKEN}` };

describe('POST /api/v1/shipment-requests', () => {
  it('closed without a configured tool; 401 for an unknown key', async () => {
    vi.stubEnv('VECTOR_API_TOKENS', '');
    expect((await call(BODY, bearer)).status).toBe(503);
    vi.stubEnv('VECTOR_API_TOKENS', `modulus=${TOKEN}`);
    const r = await call(BODY, { Authorization: 'Bearer wrong-key-wrong-key' });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ code: 'unauthorized', message: 'Unknown or missing API key or signature' });
    expect((await call(BODY)).status).toBe(401);
  });

  it('creates a submitted spare-part request, then answers the same request on a replay', async () => {
    vi.stubEnv('VECTOR_API_TOKENS', `modulus=${TOKEN}`);
    const r = await call({ ...BODY, price: 999 }, { ...bearer, 'Idempotency-Key': BODY.sourceRef });
    expect(r.status).toBe(201);
    const { ref } = (await r.json()) as { ref: string };
    expect(ref).toMatch(/^SR-2026-\d{4}$/);
    const [req] = await t.db.select().from(shipmentRequests).where(eq(shipmentRequests.ref, ref));
    expect(req).toMatchObject({
      origin: 'spare_part', state: 'submitted', projectCode: 'SAV-212', projectSource: 'chrono', modulusDealRef: 'AF-2026-0041', modulusOfferLetter: 'A',
      orderRef: 'PO-SAV-118', fromSite: 'magasin-pieces', fromCountry: 'FR', toSite: 'mine-savane', toCountry: 'CI', neededOn: '2026-12-15',
      sourceTool: 'modulus', sourceRef: 'modulus:CV-2026-0007', customerCode: 'MSAV', customerName: 'Mine de la Savane (fictive)', requestedByName: 'Modulus (API)',
      estimatedValueEur: null,
    });
    const [acct] = await t.db.select().from(users).where(eq(users.id, req.requestedById));
    expect(acct.active).toBe(false);
    const [c] = await t.db.select().from(apiCalls).where(eq(apiCalls.requestId, req.id));
    expect(JSON.stringify(c.payload)).not.toContain('999');
    expect(await t.db.$count(auditEntries, eq(auditEntries.objectRef, ref))).toBe(1);

    const again = await call(BODY, bearer);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ref });
    expect(await t.db.$count(shipmentRequests, eq(shipmentRequests.sourceRef, BODY.sourceRef))).toBe(1);
    // The same key for another source: a conflict, nothing created.
    const clash = await call({ ...BODY, sourceRef: 'modulus:CV-2026-0099' }, { ...bearer, 'Idempotency-Key': BODY.sourceRef });
    expect(clash.status).toBe(409);
    expect(await clash.json()).toMatchObject({ code: 'idempotency_conflict' });
  });

  it('a signed call (secret only)', async () => {
    vi.stubEnv('VECTOR_API_TOKENS', '');
    vi.stubEnv('VECTOR_API_SECRETS', `modulus=${SECRET}`);
    const raw = JSON.stringify({ ...BODY, sourceRef: 'modulus:CV-2026-0010', to: { siteCode: null, name: 'Chantier Lagune', country: 'CI', city: 'Abidjan' }, neededOn: null });
    const ts = String(Math.floor(Date.now() / 1000));
    const r = await call(raw, { 'X-Modulus-Timestamp': ts, 'X-Modulus-Signature': signatureOf(SECRET, ts, raw) });
    expect(r.status).toBe(201);
    const { ref } = (await r.json()) as { ref: string };
    const [req] = await t.db.select().from(shipmentRequests).where(eq(shipmentRequests.ref, ref));
    expect(req).toMatchObject({ toSite: null, toAddress: 'Chantier Lagune, Abidjan', toCountry: 'CI', readyOn: '2026-11-24', neededOn: '2026-12-24' });
    expect((await call(raw, { 'X-Modulus-Timestamp': ts, 'X-Modulus-Signature': 'v1=00' })).status).toBe(401);
    vi.stubEnv('VECTOR_API_SECRETS', '');
  });

  it('refusals carry a code the caller keeps', async () => {
    vi.stubEnv('VECTOR_API_TOKENS', `modulus=${TOKEN}`);
    const bad = async (body: unknown, status: number, code: string) => {
      const r = await call(body, bearer);
      expect(r.status).toBe(status);
      expect(await r.json()).toMatchObject({ code });
    };
    await bad('{not json', 400, 'invalid_body');
    await bad({ ...BODY, sourceRef: 'modulus:CV-2026-0011', items: [] }, 422, 'invalid_body');
    await bad({ ...BODY, sourceRef: 'modulus:CV-2026-0012', chronoNumber: 'SAV-2' }, 422, 'invalid_chrono_number');
    await bad({ ...BODY, sourceRef: 'modulus:CV-2026-0013', to: { siteCode: null, name: 'X', country: 'France', city: null } }, 422, 'invalid_site');
    const r = await call(BODY, { ...bearer, 'Content-Type': 'text/plain' });
    expect(r.status).toBe(415);
  });

  it('DK-3: a chrono number not reserved in Keystone is refused (422); an unreadable chrono is retried (503)', async () => {
    vi.stubEnv('VECTOR_API_TOKENS', `modulus=${TOKEN}`);
    const count = await t.db.$count(shipmentRequests);
    vi.stubEnv('VECTOR_KEYSTONE_CHRONO', 'simulation');
    let r = await call({ ...BODY, sourceRef: 'modulus:CV-2026-0021', chronoNumber: 'XYZ-903' }, bearer);
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ code: 'chrono_number_not_reserved' });
    vi.stubEnv('VECTOR_KEYSTONE_CHRONO', 'views');
    r = await call({ ...BODY, sourceRef: 'modulus:CV-2026-0022' }, bearer);
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ code: 'keystone_unavailable', message: expect.stringContaining('source unavailable') });
    expect(await t.db.$count(shipmentRequests)).toBe(count);
    vi.stubEnv('VECTOR_KEYSTONE_CHRONO', 'simulation');
    r = await call({ ...BODY, sourceRef: 'modulus:CV-2026-0023', chronoNumber: 'GHM-081' }, bearer);
    expect(r.status).toBe(201);
    vi.unstubAllEnvs();
  });
});
