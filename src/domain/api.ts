// Vector's API for the other tools of the suite (request DV-1 of Modulus, 1 Dec 2026; docs/API.md). Pure: the calling tools
// and their keys (VECTOR_API_TOKENS, VECTOR_API_SECRETS), the authentication of a call (bearer key and / or signature of the
// raw body, the suite's convention), the body of POST /api/v1/shipment-requests and the shipment request it gives.
// Norma § 5: another tool writes in Vector only through this API, never in its schema. No price ever enters this way: the
// declared value of a shipment stays Vector's (question DMO-1-b of Modulus).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { CHRONO_NOT_RESERVED, CHRONO_UNAVAILABLE, requestOriginCheck, type ChronoReservation, type RequestImputation } from './requests';
import { FORMATS } from './vocab';

/** The tools allowed to call Vector's API (closed list, checked by the database: shipment_requests.source_tool). */
export const API_TOOLS = ['modulus'] as const;
export type ApiTool = (typeof API_TOOLS)[number];
export const API_TOOL_LABEL: Record<ApiTool, string> = { modulus: 'Modulus' };

/** Shortest accepted key or secret. */
export const API_KEY_MIN_LENGTH = 16;
/** Largest gap between a signed call's timestamp and Vector's clock. */
export const SIGNATURE_MAX_SKEW_S = 300;
/** Largest body accepted. */
export const API_MAX_BODY_BYTES = 256 * 1024;

export interface ApiClient {
  tool: ApiTool;
  /** Bearer key: required when set. */
  token: string | null;
  /** Signature secret: a signed call is required when set. */
  secret: string | null;
}

/**
 * "modulus=<key>,other=<key>" → { modulus: '<key>' }. Every entry names a tool of API_TOOLS once, with a key of at least
 * API_KEY_MIN_LENGTH characters without a comma or a space. The message never quotes a key.
 */
export function parseToolKeys(raw: string): { keys: Partial<Record<ApiTool, string>> } | { error: string } {
  const keys: Partial<Record<ApiTool, string>> = {};
  for (const entry of raw.split(',').map((e) => e.trim()).filter(Boolean)) {
    const eq = entry.indexOf('=');
    const tool = (eq > 0 ? entry.slice(0, eq) : '').trim().toLowerCase();
    const key = eq > 0 ? entry.slice(eq + 1).trim() : '';
    if (!(API_TOOLS as readonly string[]).includes(tool)) return { error: `must be "tool=key" pairs separated by commas, tool one of ${API_TOOLS.join(', ')}` };
    if (keys[tool as ApiTool]) return { error: `names the tool "${tool}" twice` };
    if (key.length < API_KEY_MIN_LENGTH || /[\s,]/.test(key)) return { error: `the key of "${tool}" must have at least ${API_KEY_MIN_LENGTH} characters, without a space or a comma` };
    keys[tool as ApiTool] = key;
  }
  return { keys };
}

/** The API clients from the parsed tokens and secrets: a tool with neither has no access. */
export function apiClients(tokens: Partial<Record<ApiTool, string>>, secrets: Partial<Record<ApiTool, string>>): ApiClient[] {
  return API_TOOLS.filter((t) => tokens[t] || secrets[t]).map((tool) => ({ tool, token: tokens[tool] ?? null, secret: secrets[tool] ?? null }));
}

const sha = (s: string) => createHash('sha256').update(s).digest();
/** Constant-time comparison of two strings (hashed first, so lengths do not leak). */
export const sameSecret = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

/** "v1=<hex HMAC-SHA256(secret, "<timestamp>." + body)>" — the suite's signature (Modulus's outbox, Codex's webhooks). */
export const signatureOf = (secret: string, timestamp: string, body: string) =>
  `v1=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')}`;

const toolHeader = (tool: ApiTool, name: 'Timestamp' | 'Signature') => `x-${tool}-${name.toLowerCase()}`;

export type AuthResult = { ok: true; tool: ApiTool } | { ok: false; code: 'unauthorized' | 'api_disabled'; message: string };

/**
 * Who calls: the client whose every configured credential is presented and valid — its bearer key when it has one, its
 * signature (X-<Tool>-Timestamp + X-<Tool>-Signature over the raw body, at most SIGNATURE_MAX_SKEW_S apart) when it has a
 * secret. No client configured: the API is closed. Anything else: 401, with the same message (nothing said about which part).
 */
export function authenticate(clients: readonly ApiClient[], headers: { get(name: string): string | null }, body: string, nowMs: number): AuthResult {
  if (!clients.length) return { ok: false, code: 'api_disabled', message: 'The API of Vector is not open to any tool' };
  const auth = headers.get('authorization') ?? '';
  const bearer = /^Bearer\s+(\S+)$/i.exec(auth.trim())?.[1] ?? null;
  for (const c of clients) {
    if (c.token && !(bearer && sameSecret(bearer, c.token))) continue;
    if (c.secret) {
      const ts = headers.get(toolHeader(c.tool, 'Timestamp'));
      const sig = headers.get(toolHeader(c.tool, 'Signature'));
      if (!ts || !sig || !/^[0-9]{9,11}$/.test(ts)) continue;
      if (Math.abs(nowMs / 1000 - Number(ts)) > SIGNATURE_MAX_SKEW_S) continue;
      if (!sameSecret(sig.trim(), signatureOf(c.secret, ts, body))) continue;
    }
    return { ok: true, tool: c.tool };
  }
  return { ok: false, code: 'unauthorized', message: 'Unknown or missing API key or signature' };
}

const text = (max: number) => z.string().trim().min(1).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date YYYY-MM-DD is expected');

/**
 * The body of POST /api/v1/shipment-requests (ShipmentRequestPayload of Modulus's src/domain/spare-parts.ts). Unknown fields
 * are dropped (a price sent by mistake is never stored).
 */
export const ShipmentRequestBody = z.object({
  sourceRef: z.string().trim().regex(/^[a-z]+:[A-Z0-9][A-Z0-9-]{2,39}$/, 'sourceRef: "<tool>:<reference>"'),
  origin: z.literal('spare_part', { message: 'origin: only "spare_part" is accepted' }),
  title: text(200),
  modulusDeal: text(20),
  modulusOffer: z.string().trim().max(2).nullable().optional(),
  orderRef: z.string().trim().max(60).nullable().optional(),
  chronoNumber: text(20),
  customer: z.object({ code: z.string().trim().max(40).nullable().optional(), name: text(200) }),
  to: z.object({
    siteCode: z.string().trim().max(40).nullable().optional(),
    name: text(200),
    country: z.string().trim(),
    city: z.string().trim().max(120).nullable().optional(),
  }),
  orderedOn: day.nullable().optional(),
  neededOn: day.nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  items: z.array(z.object({
    line: z.number().int().min(1).max(9999),
    article: text(60),
    designation: text(300),
    quantity: z.number().positive().max(1e9),
    unit: text(12),
  })).min(1, 'items: at least one part').max(500),
});
export type ShipmentRequestBody = z.infer<typeof ShipmentRequestBody>;

/** Days added to the ready date when the call gives no date of need (default DV-1-b, docs/DECISIONS.md). */
export const DEFAULT_NEED_DAYS = 30;

/** Codes of a refusal (4xx), kept by the caller in its outbox. */
export type ApiRefusalCode = 'invalid_body' | 'invalid_request' | 'invalid_chrono_number' | 'invalid_modulus_deal' | 'chrono_number_taken' | 'chrono_number_not_reserved' | 'keystone_unavailable' | 'invalid_site' | 'source_mismatch' | 'idempotency_conflict';

export interface ApiRefusal {
  status: number;
  code: ApiRefusalCode;
  message: string;
}

export interface PlannedRequest {
  title: string;
  description: string;
  orderRef: string | null;
  imputation: RequestImputation;
  toSite: string | null;
  toAddress: string | null;
  toCountry: string;
  readyOn: string;
  neededOn: string;
  customerCode: string | null;
  customerName: string;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const qty = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));

/**
 * The shipment request a call creates, or why it is refused. `knownSite(code)` gives the country of a Vector site, null when
 * Vector has no such site (the destination is then the address sent); `keystoneCodes` are Keystone's project codes when
 * keystone.pub_projets is readable, else null (the chrono number is checked by its format only); `chrono` is what Keystone's
 * chrono says of the number (keystone.pub_numeros_projets, DK-3; absent or `off` = not checked): not reserved is a refusal
 * (422), an unreadable source a 503 the caller retries.
 */
export function planApiRequest(
  tool: ApiTool,
  b: ShipmentRequestBody,
  ctx: { today: string; knownSite: (code: string) => string | null; keystoneCodes: readonly string[] | null; chrono?: ChronoReservation },
): { ok: true; plan: PlannedRequest } | { ok: false; refusal: ApiRefusal } {
  const refuse = (status: number, code: ApiRefusalCode, message: string) => ({ ok: false as const, refusal: { status, code, message } });
  if (!b.sourceRef.startsWith(`${tool}:`)) return refuse(422, 'source_mismatch', `sourceRef must start with "${tool}:"`);
  const checked = requestOriginCheck({
    origin: 'spare_part', keystoneProject: null, chronoNumber: b.chronoNumber, costCode: null, modulusDeal: b.modulusDeal,
    modulusOffer: b.modulusOffer ?? null, orderRef: b.orderRef ?? null, incoterm: null,
  });
  if (checked.blockers.length) {
    const first = checked.blockers[0];
    const code: ApiRefusalCode = /project number/i.test(first) ? 'invalid_chrono_number' : /modulus deal|deal number/i.test(first) ? 'invalid_modulus_deal' : 'invalid_request';
    return refuse(422, code, first);
  }
  const im = checked.imputation;
  if (ctx.keystoneCodes?.includes(im.projectCode!))
    return refuse(409, 'chrono_number_taken', 'This number is a Keystone project: a spare part takes a number of its own from the chrono');
  if (ctx.chrono?.state === 'not_reserved') return refuse(422, 'chrono_number_not_reserved', CHRONO_NOT_RESERVED);
  if (ctx.chrono?.state === 'unavailable') return refuse(503, 'keystone_unavailable', CHRONO_UNAVAILABLE);
  const siteCode = b.to.siteCode?.trim() || null;
  const siteCountry = siteCode && FORMATS.siteCode.test(siteCode) ? ctx.knownSite(siteCode) : null;
  const country = (siteCountry ?? b.to.country).toUpperCase();
  if (!FORMATS.country.test(country)) return refuse(422, 'invalid_site', 'Destination: a Vector site or a country code (ISO, two letters)');
  const address = [b.to.name, b.to.city].filter((x): x is string => !!x && !!x.trim()).join(', ');
  const readyOn0 = b.orderedOn && b.orderedOn > ctx.today ? b.orderedOn : ctx.today;
  const neededOn = b.neededOn ?? addDays(readyOn0, DEFAULT_NEED_DAYS);
  // A date of need already past (or before the ready date): the request keeps it, the ready date steps back to it.
  const readyOn = neededOn < readyOn0 ? neededOn : readyOn0;
  const description = b.description?.trim() || b.items.map((i) => `${qty(i.quantity)} ${i.unit} × ${i.article} ${i.designation}`).join('\n');
  return {
    ok: true,
    plan: {
      title: b.title, description: description.slice(0, 2000), orderRef: b.orderRef?.trim() || null, imputation: im,
      toSite: siteCountry ? siteCode : null, toAddress: siteCountry ? null : address, toCountry: country, readyOn, neededOn,
      customerCode: b.customer.code?.trim() || null, customerName: b.customer.name,
    },
  };
}
