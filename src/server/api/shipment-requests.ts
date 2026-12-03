import 'server-only';
// POST /api/v1/shipment-requests (request DV-1 of Modulus; docs/API.md): another tool of the suite creates a shipment request
// in Vector — today Modulus, at the order of spare parts (D-3). The caller is authenticated by the route
// (src/app/api/v1/shipment-requests/route.ts); here: the body checked against Vector's rules (src/domain/api.ts,
// src/domain/requests.ts), the replay of a call already received (same idempotency key or same source reference → the same
// request), then the request, its call row and its audit row written in ONE transaction. The request is created "submitted"
// by the tool's service account, so it lands in the shipping team's triage with its origin shown.
import { and, asc, eq, or } from 'drizzle-orm';
import { API_TOOL_LABEL, planApiRequest, type ApiRefusal, type ApiTool, type ShipmentRequestBody } from '@/domain/api';
import { modulusReference } from '@/domain/requests';
import { getConfig } from '@/server/config';
import { getDb } from '@/server/db/client';
import { rebuildPublishedTasks } from '@/server/tasks/projection';
import { writeAudit } from '@/server/db/helpers';
import { apiCalls, shipmentRequests, sites, users } from '@/server/db/schema';
import type { Tx } from '@/server/db/types';
import { businessToday } from '@/server/clock';
import { checkChronoNumber } from '@/server/integrations/keystone/project-numbers';
import { readKeystoneProjects } from '@/server/integrations/keystone/projects';
import { nextRef } from '@/server/shipping/write';

export type ApiOutcome =
  | { kind: 'created'; ref: string }
  | { kind: 'replayed'; ref: string }
  | { kind: 'refused'; refusal: ApiRefusal }
  /** Vector cannot take the request now (no departure site configured): the caller retries later. */
  | { kind: 'unavailable'; code: string; message: string };

/** The service account of a tool: requests it creates carry it as their requester (never signs in: inactive). */
export const serviceAccountEmail = (tool: ApiTool) => `api.${tool}@vector.invalid`;

async function serviceAccount(t: Tx, tool: ApiTool): Promise<{ id: string; name: string }> {
  const email = serviceAccountEmail(tool);
  const name = `${API_TOOL_LABEL[tool]} (API)`;
  await t.insert(users).values({ email, name, active: false }).onConflictDoNothing({ target: users.email });
  const [u] = await t.select({ id: users.id, name: users.name }).from(users).where(eq(users.email, email));
  return u;
}

/** The departure of a spare part: VECTOR_SPARE_PARTS_SITE when it is an active site, else the first active warehouse. */
async function departure(t: Tx): Promise<{ code: string; country: string } | null> {
  const wanted = getConfig().api.sparePartsSite;
  if (wanted) {
    const [s] = await t.select({ code: sites.code, country: sites.country }).from(sites).where(and(eq(sites.code, wanted), eq(sites.active, true)));
    return s ?? null;
  }
  const [w] = await t.select({ code: sites.code, country: sites.country }).from(sites)
    .where(and(eq(sites.kind, 'warehouse'), eq(sites.active, true))).orderBy(asc(sites.code)).limit(1);
  return w ?? null;
}

/** The request already created by a call with this key or this source reference, or a conflict when they disagree. */
async function replayOf(t: Tx, tool: ApiTool, key: string, sourceRef: string): Promise<ApiOutcome | null> {
  const rows = await t.select({ key: apiCalls.idempotencyKey, sourceRef: apiCalls.sourceRef, ref: shipmentRequests.ref }).from(apiCalls)
    .innerJoin(shipmentRequests, eq(shipmentRequests.id, apiCalls.requestId))
    .where(and(eq(apiCalls.tool, tool), or(eq(apiCalls.idempotencyKey, key), eq(apiCalls.sourceRef, sourceRef))));
  if (!rows.length) return null;
  if (rows.length === 1 && rows[0].key === key && rows[0].sourceRef === sourceRef) return { kind: 'replayed', ref: rows[0].ref };
  return { kind: 'refused', refusal: { status: 409, code: 'idempotency_conflict', message: 'This idempotency key or source reference was already used for another request' } };
}

/**
 * Creates the shipment request of a call (or answers the one already created). `idempotencyKey` defaults to the body's
 * sourceRef. Keystone's projects and its reserved chrono numbers are read before the transaction (other tools' views).
 */
export async function createShipmentRequestFromApi(tool: ApiTool, body: ShipmentRequestBody, idempotencyKey: string | null): Promise<ApiOutcome> {
  const key = idempotencyKey ?? body.sourceRef;
  const db = await getDb();
  const today = await businessToday();
  // A replay answers at once, without reading Keystone again.
  const early = await db.transaction((t) => replayOf(t, tool, key, body.sourceRef));
  if (early) return early;
  const projects = await readKeystoneProjects();
  const keystoneCodes = projects.state === 'available' ? projects.rows.map((r) => r.code) : null;
  // DK-3: the chrono number must be reserved in Keystone (VECTOR_KEYSTONE_CHRONO; off = format only).
  const chrono = await checkChronoNumber(body.chronoNumber.trim().toUpperCase());
  try {
    return await db.transaction(async (t): Promise<ApiOutcome> => {
      const again = await replayOf(t, tool, key, body.sourceRef);
      if (again) return again;
      const known = new Map((await t.select({ code: sites.code, country: sites.country }).from(sites).where(eq(sites.active, true))).map((s) => [s.code, s.country]));
      const planned = planApiRequest(tool, body, { today, knownSite: (c) => known.get(c) ?? null, keystoneCodes, chrono });
      if (!planned.ok) return { kind: 'refused', refusal: planned.refusal };
      const p = planned.plan;
      const from = await departure(t);
      if (!from) return { kind: 'unavailable', code: 'no_departure_site', message: 'Vector has no departure site for spare parts (VECTOR_SPARE_PARTS_SITE)' };
      const account = await serviceAccount(t, tool);
      const ref = await nextRef(t, 'SR', today);
      const now = new Date();
      const [r] = await t.insert(shipmentRequests).values({
        ref, origin: 'spare_part', title: p.title, description: p.description, projectCode: p.imputation.projectCode, projectSource: p.imputation.projectSource,
        costCode: null, modulusDealRef: p.imputation.modulusDealRef, modulusOfferLetter: p.imputation.modulusOfferLetter, orderRef: p.orderRef,
        fromSite: from.code, fromCountry: from.country, toSite: p.toSite, toAddress: p.toAddress, toCountry: p.toCountry,
        readyOn: p.readyOn, neededOn: p.neededOn, urgency: 'normal', dangerousGoods: 'unknown', state: 'submitted', submittedAt: now,
        requestedById: account.id, requestedByName: account.name, sourceTool: tool, sourceRef: body.sourceRef,
        customerCode: p.customerCode, customerName: p.customerName,
      }).returning({ id: shipmentRequests.id });
      await t.insert(apiCalls).values({ tool, idempotencyKey: key, sourceRef: body.sourceRef, requestId: r.id, payload: body as unknown as Record<string, unknown>, receivedAt: now });
      const modulus = modulusReference(p.imputation.modulusDealRef, p.imputation.modulusOfferLetter);
      await writeAudit(t, {
        actorName: account.name, actorUserId: null, actorRole: null, objectRef: ref, area: 'Requests', entityType: 'request', entityId: r.id,
        change: `request created and submitted through the API by ${API_TOOL_LABEL[tool]} (${body.sourceRef}) · Modulus ${modulus} · project ${p.imputation.projectCode}`,
        occurredAt: now,
      });
      // The submitted request waits for triage: published at once (vector.pub_taches).
      await rebuildPublishedTasks(t);
      return { kind: 'created', ref };
    });
  } catch (e) {
    // Two calls of the same source at the same instant: the second one meets the unique keys, and answers the first's request.
    if ((e as { cause?: { code?: string }; code?: string })?.cause?.code === '23505' || (e as { code?: string })?.code === '23505') {
      const late = await db.transaction((t) => replayOf(t, tool, key, body.sourceRef));
      if (late) return late;
    }
    throw e;
  }
}
