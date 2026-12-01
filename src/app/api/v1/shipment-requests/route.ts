// POST /api/v1/shipment-requests — another tool of the suite creates a shipment request in Vector (request DV-1 of Modulus;
// contract docs/API.md). No session: the caller is a tool, authenticated by its key (Authorization: Bearer) and / or the
// signature of the raw body (X-<Tool>-Timestamp + X-<Tool>-Signature), configured by VECTOR_API_TOKENS / VECTOR_API_SECRETS.
// Answers: 201 { ref } created, 200 { ref } replay (same Idempotency-Key or sourceRef), 4xx { code, message } refused (the
// caller keeps it), 503 { code, message } to retry later. Keys and bodies are never logged.
import { z } from 'zod';
import { API_MAX_BODY_BYTES, authenticate, ShipmentRequestBody } from '@/domain/api';
import { createShipmentRequestFromApi } from '@/server/api/shipment-requests';
import { getConfig } from '@/server/config';
import { log } from '@/server/log';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } as const;
const answer = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const refusal = (status: number, code: string, message: string) => answer(status, { code, message });

export async function POST(request: Request): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > API_MAX_BODY_BYTES) return refusal(413, 'body_too_large', `The body exceeds ${API_MAX_BODY_BYTES} bytes`);
  const raw = await request.text();
  if (Buffer.byteLength(raw) > API_MAX_BODY_BYTES) return refusal(413, 'body_too_large', `The body exceeds ${API_MAX_BODY_BYTES} bytes`);

  const auth = authenticate(getConfig().api.clients, request.headers, raw, Date.now());
  if (!auth.ok) {
    log.warn('API call refused', { route: 'shipment-requests', code: auth.code });
    return auth.code === 'api_disabled' ? refusal(503, auth.code, auth.message) : new Response(JSON.stringify({ code: auth.code, message: auth.message }), {
      status: 401, headers: { ...HEADERS, 'WWW-Authenticate': 'Bearer realm="vector"' },
    });
  }

  if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return refusal(415, 'unsupported_media_type', 'The body must be JSON (Content-Type: application/json)');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return refusal(400, 'invalid_body', 'The body is not valid JSON');
  }
  const parsed = ShipmentRequestBody.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return refusal(422, 'invalid_body', `${issue.path.join('.') || 'body'}: ${issue.message}`);
  }
  const key = request.headers.get('idempotency-key')?.trim() || null;
  if (key !== null && !/^[A-Za-z0-9:._-]{8,120}$/.test(key)) return refusal(400, 'invalid_idempotency_key', 'Idempotency-Key: 8 to 120 letters, digits, ":", ".", "_" or "-"');

  try {
    const r = await createShipmentRequestFromApi(auth.tool, parsed.data, key);
    if (r.kind === 'created') {
      log.info('Shipment request created through the API', { tool: auth.tool, ref: r.ref });
      return answer(201, { ref: r.ref });
    }
    if (r.kind === 'replayed') return answer(200, { ref: r.ref });
    if (r.kind === 'unavailable') {
      log.warn('API call could not be handled', { tool: auth.tool, code: r.code });
      return refusal(503, r.code, r.message);
    }
    return refusal(r.refusal.status, r.refusal.code, r.refusal.message);
  } catch (e) {
    if (e instanceof z.ZodError) return refusal(422, 'invalid_body', e.issues[0]?.message ?? 'invalid body');
    log.error('API call failed', { tool: auth.tool, err: e });
    return refusal(500, 'internal_error', 'The request could not be created; try again later');
  }
}
