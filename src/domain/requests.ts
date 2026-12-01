// Rules of a shipment request by origin (docs/spec/01 § 1). Pure: the Server Functions ask them with what they read and the
// forms show the same messages (EN source strings).
//
// - D-3 (owner, 30 Nov 2026): a spare part goes through Modulus, which makes the offer; the order is then placed and shipped.
//   The request carries the Modulus deal (and the offer) as a read-only reference, and a project number taken from the
//   company's project-number chrono — the same chrono as Keystone's projects — without a Keystone project behind it.
// - D-2 (default): a purchase-order pick-up only when the transport is the group's, i.e. a purchase Incoterm of group E or F.
// - T-4 (default): site reception is recorded in Keystone for a project shipment; for any other shipment the requester
//   confirms the reception in Vector.
import { FORMATS, type RequestOrigin } from './vocab';

/** Where the project number of a request comes from. */
export const PROJECT_SOURCES = ['keystone', 'chrono'] as const;
export type ProjectSource = (typeof PROJECT_SOURCES)[number];
export const PROJECT_SOURCE_LABEL: Record<ProjectSource, string> = {
  keystone: 'Keystone project',
  chrono: 'Project number (chrono, no Keystone project)',
};

/** Purchase Incoterms that leave the main carriage to the group as buyer (groups E and F): the only purchases Vector picks up. */
export const PURCHASE_PICKUP_INCOTERMS = ['EXW', 'FCA', 'FAS', 'FOB'] as const;

export interface RequestOriginInput {
  origin: RequestOrigin;
  /** Code typed in the "Keystone project" field. */
  keystoneProject: string | null;
  /** Project number typed for a spare part (taken from the chrono). */
  chronoNumber: string | null;
  costCode: string | null;
  modulusDeal: string | null;
  modulusOffer: string | null;
  orderRef: string | null;
  incoterm: string | null;
}

export interface RequestImputation {
  projectCode: string | null;
  projectSource: ProjectSource | null;
  costCode: string | null;
  modulusDealRef: string | null;
  modulusOfferLetter: string | null;
}

/**
 * Why a request cannot be saved (an empty list means it can), and the imputation it is saved with. A spare part needs its
 * Modulus deal and its chrono project number and never names a Keystone project; the other origins never carry a Modulus deal.
 */
export function requestOriginCheck(i: RequestOriginInput): { blockers: string[]; imputation: RequestImputation } {
  const b: string[] = [];
  const up = (v: string | null) => (v && v.trim() ? v.trim().toUpperCase() : null);
  const keystone = up(i.keystoneProject), chrono = up(i.chronoNumber), deal = up(i.modulusDeal), offer = up(i.modulusOffer), cost = up(i.costCode);
  if (cost && !FORMATS.costCode.test(cost)) b.push('Cost code: capitals, digits and dashes');
  if (i.origin === 'spare_part') {
    if (!deal) b.push('A spare part comes from a Modulus offer: the deal number (AF-…) is required');
    else if (!FORMATS.modulusDeal.test(deal)) b.push('Modulus deal: AF-YYYY-NNNN');
    if (offer && !FORMATS.modulusOffer.test(offer)) b.push('Modulus offer: one letter (A, B…)');
    if (!chrono) b.push('A spare part carries a project number from the chrono');
    else if (!FORMATS.chronoNumber.test(chrono)) b.push('Project number: three capitals, a dash and the chrono number (ABC-123)');
    if (keystone) b.push('A spare part has no Keystone project: give its chrono number instead');
    return { blockers: b, imputation: { projectCode: chrono, projectSource: chrono ? 'chrono' : null, costCode: cost, modulusDealRef: deal, modulusOfferLetter: deal ? offer : null } };
  }
  if (deal || offer) b.push('Only a spare part refers to a Modulus offer');
  if (chrono) b.push('A chrono project number is given for a spare part only');
  if (keystone && !FORMATS.projectCode.test(keystone)) b.push('Project code: capitals, digits and dashes');
  if (!keystone && !cost) b.push('A project or a cost code is required');
  if (i.origin === 'purchase_order') {
    if (!i.orderRef?.trim()) b.push('A purchase-order pick-up needs the order number');
    if (!i.incoterm) b.push('A purchase-order pick-up needs the purchase Incoterm');
    else if (!(PURCHASE_PICKUP_INCOTERMS as readonly string[]).includes(i.incoterm))
      b.push('The supplier delivers under this Incoterm: Vector picks up only EXW, FCA, FAS or FOB purchases');
  }
  return { blockers: b, imputation: { projectCode: keystone, projectSource: keystone ? 'keystone' : null, costCode: cost, modulusDealRef: null, modulusOfferLetter: null } };
}

/** "AF-2026-0027 · B" — the Modulus reference of a spare part, as shown. */
export const modulusReference = (deal: string | null, offer: string | null) => (deal ? (offer ? `${deal} · ${offer}` : deal) : null);

/**
 * Check of a chrono number against Keystone's projects once keystone.pub_projets is readable: a number that is a Keystone
 * project is refused for a spare part (it would have two managements). Unreadable source: the format alone (state shown).
 */
export function chronoNumberClash(number: string, keystoneCodes: readonly string[] | null): 'free' | 'keystone_project' | 'unchecked' {
  if (!keystoneCodes) return 'unchecked';
  return keystoneCodes.includes(number) ? 'keystone_project' : 'free';
}

/**
 * What Keystone's chrono says of a spare part's number (DK-3, keystone.pub_numeros_projets): not checked (`off`, the format
 * alone), reserved (by which tool, for which reference), not reserved, or the source could not be read.
 */
export type ChronoReservation =
  | { state: 'off' }
  | { state: 'reserved'; tool: string | null; reference: string | null }
  | { state: 'not_reserved' }
  | { state: 'unavailable'; reason: string };

/** Refusal of a chrono number not reserved in Keystone. */
export const CHRONO_NOT_RESERVED = 'This number is not reserved in Keystone’s project chrono: reserve it first (DK-3)';
/** Refusal when Keystone's chrono cannot be read (source unavailable): the number cannot be checked. */
export const CHRONO_UNAVAILABLE = 'Keystone’s project chrono is unavailable (source unavailable): the number cannot be checked, try again later';

/** Why a spare part's chrono number is refused after Keystone's chrono was asked, or null when it may be used. */
export function chronoReservationRefusal(r: ChronoReservation): string | null {
  if (r.state === 'not_reserved') return CHRONO_NOT_RESERVED;
  if (r.state === 'unavailable') return CHRONO_UNAVAILABLE;
  return null;
}

/**
 * Who records the reception of a shipment (T-4): Keystone when one of its requests is a Keystone project (with the punch-list
 * reserves), else the requester in Vector.
 */
export const receptionIn = (requests: readonly { projectSource: string | null }[]): 'keystone' | 'vector' =>
  requests.some((r) => r.projectSource === 'keystone') ? 'keystone' : 'vector';
