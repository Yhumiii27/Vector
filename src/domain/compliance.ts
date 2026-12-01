// Export compliance checklist (docs/spec/03 § 2). Pure: which checks apply, their proposed state, and whether the
// checklist is cleared.
import { todayOf } from './clock';
import type { CheckState, ComplianceCheck, CountryRisk } from './vocab';

export interface ComplianceFacts {
  international: boolean;
  destinationRisk: CountryRisk;
  transitRisks: readonly CountryRisk[];
  dualUseLines: number;
  dualUseLicence: boolean;
  dangerousGoodsLines: number;
  dgDeclaration: boolean;
}

/** The checks that apply and the state the rules propose (a person still records screening and waivers). */
export function proposedChecks(f: ComplianceFacts): Record<ComplianceCheck, CheckState> {
  const worst = [f.destinationRisk, ...f.transitRisks].reduce<CountryRisk>((a, r) => (RISK_ORDER[r] > RISK_ORDER[a] ? r : a), 'none');
  return {
    destination: !f.international ? 'na' : worst === 'embargoed' ? 'blocked' : worst === 'restricted' ? 'pending' : 'ok',
    screening: f.international ? 'pending' : 'na',
    dual_use: f.dualUseLines === 0 ? 'na' : f.dualUseLicence ? 'ok' : 'blocked',
    dangerous_goods: f.dangerousGoodsLines === 0 ? 'na' : f.dgDeclaration ? 'ok' : 'pending',
    end_use: f.international && worst === 'restricted' ? 'pending' : 'na',
  };
}

const RISK_ORDER: Record<CountryRisk, number> = { none: 0, watch: 1, restricted: 2, embargoed: 3 };

/** Cleared when every check is ok, not applicable or waived. */
export const complianceCleared = (states: readonly CheckState[]) => states.length > 0 && states.every((s) => s === 'ok' || s === 'na' || s === 'waived');

/** An embargoed country can never be waived: only Compliance may waive, and never an embargo. */
export function waiverBlockers(check: ComplianceCheck, destinationRisk: CountryRisk, reason: string, isCompliance: boolean): string[] {
  const b: string[] = [];
  if (!isCompliance) b.push('Only the compliance role waives a check');
  if (check === 'destination' && destinationRisk === 'embargoed') b.push('An embargoed destination cannot be waived');
  if (!reason.trim()) b.push('A reason is required');
  return b;
}

/** A sanctions screening is valid six months at most (D-9): it is redone for a new consignee and at the latest after this. */
export const SCREENING_VALID_MONTHS = 6;

/** True when an "ok" screening recorded on `screenedOn` (ISO day) is older than six months on `today`. */
export function screeningExpired(screenedOn: string | null, today: string): boolean {
  if (!screenedOn) return false;
  const d = new Date(`${screenedOn}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + SCREENING_VALID_MONTHS);
  return d.toISOString().slice(0, 10) < today;
}

/** Business day (Europe/Paris) of the instant a check was recorded, null when it was never recorded. */
export const recordedOn = (at: Date | null): string | null => (at ? todayOf({ kind: 'real' }, at) : null);

/** A check as recorded: its state and the business day it was recorded on. */
export interface RecordedCheck {
  check: ComplianceCheck;
  state: CheckState;
  on: string | null;
}

/**
 * The state a recorded check counts for on `today`: an "ok" sanctions screening older than six months counts as pending
 * again (D-9), so the checklist is no longer cleared until the consignee is screened again. Every other state is as recorded.
 */
export function effectiveCheckState(c: RecordedCheck, today: string): CheckState {
  return c.check === 'screening' && c.state === 'ok' && screeningExpired(c.on, today) ? 'pending' : c.state;
}

/** True when the checklist holds an "ok" screening that has expired on `today` (D-9). */
export const hasExpiredScreening = (checks: readonly RecordedCheck[], today: string) =>
  checks.some((c) => c.check === 'screening' && c.state === 'ok' && screeningExpired(c.on, today));

/** Cleared on `today`: every check ok, not applicable or waived, an expired screening counting as pending (D-9). */
export const complianceClearedOn = (checks: readonly RecordedCheck[], today: string) =>
  complianceCleared(checks.map((c) => effectiveCheckState(c, today)));
