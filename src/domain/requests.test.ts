// Value tests of the request rules by origin (D-2, D-3, T-4) and of the screening validity (D-9).
import { describe, expect, it } from 'vitest';
import { screeningExpired } from './compliance';
import { CHRONO_NOT_RESERVED, CHRONO_UNAVAILABLE, chronoNumberClash, chronoReservationRefusal, modulusReference, receptionIn, requestOriginCheck, type RequestOriginInput } from './requests';

const base: RequestOriginInput = { origin: 'spare_part', keystoneProject: null, chronoNumber: null, costCode: null, modulusDeal: null, modulusOffer: null, orderRef: null, incoterm: null };

describe('spare parts come from a Modulus offer and carry a chrono project number (D-3)', () => {
  it('needs the deal and the chrono number, refuses a Keystone project', () => {
    expect(requestOriginCheck(base).blockers).toEqual([
      'A spare part comes from a Modulus offer: the deal number (AF-…) is required',
      'A spare part carries a project number from the chrono',
    ]);
    expect(requestOriginCheck({ ...base, modulusDeal: 'AF-26-1', chronoNumber: 'MCC73', modulusOffer: 'BB' }).blockers).toEqual([
      'Modulus deal: AF-YYYY-NNNN', 'Modulus offer: one letter (A, B…)', 'Project number: three capitals, a dash and the chrono number (ABC-123)',
    ]);
    expect(requestOriginCheck({ ...base, modulusDeal: 'AF-2026-0027', chronoNumber: 'MCC-073', keystoneProject: 'HLT-026' }).blockers)
      .toEqual(['A spare part has no Keystone project: give its chrono number instead']);
  });
  it('saves the chrono number as the project code, with its source and the offer (upper case)', () => {
    const r = requestOriginCheck({ ...base, modulusDeal: ' af-2026-0027 ', modulusOffer: 'b', chronoNumber: 'mcc-073', costCode: 'sav-pieces' });
    expect(r.blockers).toEqual([]);
    expect(r.imputation).toEqual({ projectCode: 'MCC-073', projectSource: 'chrono', costCode: 'SAV-PIECES', modulusDealRef: 'AF-2026-0027', modulusOfferLetter: 'B' });
    expect(modulusReference('AF-2026-0027', 'B')).toBe('AF-2026-0027 · B');
    expect(modulusReference('AF-2026-0027', null)).toBe('AF-2026-0027');
    expect(modulusReference(null, 'B')).toBeNull();
  });
  it('a chrono number that is a Keystone project is refused once Keystone is readable', () => {
    expect(chronoNumberClash('MCC-073', null)).toBe('unchecked');
    expect(chronoNumberClash('MCC-073', ['HLT-026'])).toBe('free');
    expect(chronoNumberClash('HLT-026', ['HLT-026'])).toBe('keystone_project');
  });
  it('DK-3: a number not reserved in Keystone’s chrono is refused; an unreadable chrono refuses with its reason', () => {
    expect(chronoReservationRefusal({ state: 'off' })).toBeNull();
    expect(chronoReservationRefusal({ state: 'reserved', tool: 'modulus', reference: null })).toBeNull();
    expect(chronoReservationRefusal({ state: 'not_reserved' })).toBe(CHRONO_NOT_RESERVED);
    expect(chronoReservationRefusal({ state: 'unavailable', reason: 'x' })).toBe(CHRONO_UNAVAILABLE);
    expect(CHRONO_UNAVAILABLE).toContain('source unavailable');
  });
  it('only a spare part refers to Modulus or to a chrono number', () => {
    const p = { ...base, origin: 'project' as const, keystoneProject: 'hlt-026' };
    expect(requestOriginCheck(p).imputation).toMatchObject({ projectCode: 'HLT-026', projectSource: 'keystone', modulusDealRef: null });
    expect(requestOriginCheck({ ...p, modulusDeal: 'AF-2026-0027' }).blockers).toEqual(['Only a spare part refers to a Modulus offer']);
    expect(requestOriginCheck({ ...p, chronoNumber: 'MCC-073' }).blockers).toEqual(['A chrono project number is given for a spare part only']);
    expect(requestOriginCheck({ ...p, keystoneProject: null }).blockers).toEqual(['A project or a cost code is required']);
  });
});

describe('purchase-order pick-ups (D-2)', () => {
  const po = { ...base, origin: 'purchase_order' as const, keystoneProject: 'QFR-015', orderRef: 'CA-26-04412' };
  it('E and F purchase Incoterms only, with the order number', () => {
    expect(requestOriginCheck({ ...po, incoterm: 'FCA' }).blockers).toEqual([]);
    expect(requestOriginCheck({ ...po, incoterm: 'EXW' }).blockers).toEqual([]);
    expect(requestOriginCheck({ ...po, incoterm: 'DAP' }).blockers).toEqual(['The supplier delivers under this Incoterm: Vector picks up only EXW, FCA, FAS or FOB purchases']);
    expect(requestOriginCheck({ ...po, orderRef: null, incoterm: null }).blockers).toEqual(['A purchase-order pick-up needs the order number', 'A purchase-order pick-up needs the purchase Incoterm']);
  });
});

describe('reception (T-4) and screening (D-9)', () => {
  it('Keystone records the reception of a project shipment, the requester the others', () => {
    expect(receptionIn([{ projectSource: 'keystone' }, { projectSource: 'chrono' }])).toBe('keystone');
    expect(receptionIn([{ projectSource: 'chrono' }, { projectSource: null }])).toBe('vector');
  });
  it('a screening is valid six months', () => {
    expect(screeningExpired('2026-05-24', '2026-11-24')).toBe(false);
    expect(screeningExpired('2026-05-23', '2026-11-24')).toBe(true);
    expect(screeningExpired(null, '2026-11-24')).toBe(false);
  });
});
