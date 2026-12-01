// Vector's API for the other tools (DV-1): keys, authentication of a call, body and the request it gives.
import { describe, expect, it } from 'vitest';
import { API_BODY as BODY } from '@/test/api-fixtures';
import { apiClients, authenticate, parseToolKeys, planApiRequest, ShipmentRequestBody, signatureOf } from './api';

const TOKEN = 'tok-modulus-0123456789';
const SECRET = 'sec-modulus-0123456789abcdef';
const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });


describe('keys of the calling tools', () => {
  it('reads "tool=key" pairs and refuses the rest without quoting a key', () => {
    expect(parseToolKeys(`modulus=${TOKEN}`)).toEqual({ keys: { modulus: TOKEN } });
    expect(parseToolKeys('keystone=abcdefghijklmnopqrst')).toHaveProperty('error');
    expect(parseToolKeys('modulus=short')).toEqual({ error: 'the key of "modulus" must have at least 16 characters, without a space or a comma' });
    expect(parseToolKeys(`modulus=${TOKEN},modulus=${TOKEN}`)).toHaveProperty('error');
    expect(apiClients({}, {})).toEqual([]);
    expect(apiClients({ modulus: TOKEN }, { modulus: SECRET })).toEqual([{ tool: 'modulus', token: TOKEN, secret: SECRET }]);
  });
});

describe('authentication of a call', () => {
  const now = Date.UTC(2026, 11, 1, 9, 0, 0);
  const ts = String(Math.floor(now / 1000));
  const body = '{"a":1}';
  it('no client: the API is closed', () => {
    expect(authenticate([], headers({}), body, now)).toMatchObject({ ok: false, code: 'api_disabled' });
  });
  it('a bearer key', () => {
    const c = apiClients({ modulus: TOKEN }, {});
    expect(authenticate(c, headers({ authorization: `Bearer ${TOKEN}` }), body, now)).toEqual({ ok: true, tool: 'modulus' });
    expect(authenticate(c, headers({ authorization: 'Bearer nope-nope-nope-nope' }), body, now)).toMatchObject({ ok: false, code: 'unauthorized' });
    expect(authenticate(c, headers({}), body, now)).toMatchObject({ ok: false, code: 'unauthorized' });
  });
  it('a signature of the raw body, recent', () => {
    const c = apiClients({}, { modulus: SECRET });
    const sig = signatureOf(SECRET, ts, body);
    expect(authenticate(c, headers({ 'x-modulus-timestamp': ts, 'x-modulus-signature': sig }), body, now)).toEqual({ ok: true, tool: 'modulus' });
    expect(authenticate(c, headers({ 'x-modulus-timestamp': ts, 'x-modulus-signature': sig }), '{"a":2}', now)).toMatchObject({ ok: false });
    expect(authenticate(c, headers({ 'x-modulus-timestamp': ts, 'x-modulus-signature': sig }), body, now + 301_000)).toMatchObject({ ok: false });
  });
  it('both configured: both required', () => {
    const c = apiClients({ modulus: TOKEN }, { modulus: SECRET });
    const sig = signatureOf(SECRET, ts, body);
    expect(authenticate(c, headers({ authorization: `Bearer ${TOKEN}` }), body, now)).toMatchObject({ ok: false });
    expect(authenticate(c, headers({ authorization: `Bearer ${TOKEN}`, 'x-modulus-timestamp': ts, 'x-modulus-signature': sig }), body, now)).toEqual({ ok: true, tool: 'modulus' });
  });
});

describe('the request a call gives', () => {
  const ctx = { today: '2026-11-24', knownSite: (c: string) => (c === 'mine-savane' ? 'CI' : null), keystoneCodes: null as string[] | null };
  const plan = (o: Record<string, unknown> = {}, c: Parameters<typeof planApiRequest>[2] = ctx) => planApiRequest('modulus', ShipmentRequestBody.parse({ ...BODY, ...o }), c);

  it('a spare part with its chrono number, never a price', () => {
    const r = plan({ price: 1200, unitPrice: 600 });
    expect(r).toMatchObject({ ok: true, plan: { toSite: 'mine-savane', toAddress: null, toCountry: 'CI', readyOn: '2026-11-24', neededOn: '2026-12-15', customerName: 'Mine de la Savane (fictive)',
      imputation: { projectCode: 'SAV-212', projectSource: 'chrono', modulusDealRef: 'AF-2026-0041', modulusOfferLetter: 'A' } } });
    expect(JSON.stringify(ShipmentRequestBody.parse({ ...BODY, price: 1200 }))).not.toContain('1200');
  });
  it('an unknown site: the address sent; no date of need: 30 days', () => {
    expect(plan({ to: { siteCode: 'chantier-x', name: 'Chantier X', country: 'ma', city: 'Ville' }, neededOn: null })).toMatchObject({
      ok: true, plan: { toSite: null, toAddress: 'Chantier X, Ville', toCountry: 'MA', neededOn: '2026-12-24' },
    });
    expect(plan({ to: { siteCode: null, name: 'Chantier X', country: 'Maroc', city: null } })).toMatchObject({ ok: false, refusal: { status: 422, code: 'invalid_site' } });
  });
  it('the rules of Vector: chrono format, Keystone project, deal, source', () => {
    expect(plan({ chronoNumber: 'SAV-21' })).toMatchObject({ ok: false, refusal: { code: 'invalid_chrono_number' } });
    expect(plan({ modulusDeal: 'AF-26-1' })).toMatchObject({ ok: false, refusal: { code: 'invalid_modulus_deal' } });
    expect(plan({}, { ...ctx, keystoneCodes: ['SAV-212'] })).toMatchObject({ ok: false, refusal: { status: 409, code: 'chrono_number_taken' } });
    expect(plan({ sourceRef: 'other:CV-2026-0007' })).toMatchObject({ ok: false, refusal: { code: 'source_mismatch' } });
  });
  it('DK-3: the chrono number must be reserved in Keystone once checked; an unreadable chrono is retried (503)', () => {
    expect(plan({}, { ...ctx, chrono: { state: 'off' } })).toMatchObject({ ok: true });
    expect(plan({}, { ...ctx, chrono: { state: 'reserved', tool: 'modulus', reference: 'AF-2026-0041' } })).toMatchObject({ ok: true });
    expect(plan({}, { ...ctx, chrono: { state: 'not_reserved' } })).toMatchObject({ ok: false, refusal: { status: 422, code: 'chrono_number_not_reserved' } });
    expect(plan({}, { ...ctx, chrono: { state: 'unavailable', reason: 'relation does not exist' } })).toMatchObject({ ok: false, refusal: { status: 503, code: 'keystone_unavailable' } });
  });
  it('a date of need already past: the ready date steps back to it', () => {
    expect(plan({ neededOn: '2026-11-20' })).toMatchObject({ ok: true, plan: { readyOn: '2026-11-20', neededOn: '2026-11-20' } });
  });
  it('the body: spare parts only, at least one part', () => {
    expect(ShipmentRequestBody.safeParse({ ...BODY, origin: 'project' }).success).toBe(false);
    expect(ShipmentRequestBody.safeParse({ ...BODY, items: [] }).success).toBe(false);
  });
});
