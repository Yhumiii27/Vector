// Sidebar model (pure): the common block (Norma's base-nav, norma/charte/COQUE.md § 2 bis: Home, My tasks, My approvals,
// My shipments, Shipment requests) then the sections by theme the viewer sees, with the active entry — one icon each in the
// one-level bar of Norma 3.4 (COQUE.md § 2 quater: Shipments, Tracking, Partners and customs, Administration; a section of
// one page is rendered as an entry). Screens of one object (a `[code]` in their path) are reached from their list, not listed.
import { baseNav, type BaseNavItem } from '@norma/charte/ds/base-nav';
import type { RailShape } from '@norma/charte/ds/coque-rules';
import type { RoleKey } from '@/config/roles';
import { SCREENS, SECTION_LABEL, canSee, matchScreen, screenHref, type ScreenId, type Section } from '@/config/screens';

export interface NavEntry {
  id: ScreenId;
  label: string;
  href: string;
  active: boolean;
  /** Count shown next to the entry (open requests, shipments at risk…). */
  count?: number;
}

export interface NavSection {
  key: Exclude<Section, 'base'>;
  label: string;
  entries: NavEntry[];
  active: boolean;
}

/** Badges of the common block: the person's open tasks and approvals in the whole suite (`baseCounts`). */
export type BaseCounts = { tasks?: number; approvals?: number };

/** Counts of the common block: the suite's badges, and « Shipment requests » the requests to triage (as in its former section). */
export const blockCounts = (baseCounts: BaseCounts, counts: Partial<Record<ScreenId, number>>): Partial<Record<string, number>> => ({ ...baseCounts, requests: counts.requests });

export function buildNav(roles: readonly RoleKey[], pathname: string, counts: Partial<Record<ScreenId, number>> = {}, baseCounts: BaseCounts = {}): { base: BaseNavItem[]; sections: NavSection[] } {
  const current = matchScreen(pathname)?.id ?? null;
  const active = current === 'shipment' ? 'shipments' : current === 'partner' ? 'partners' : current;
  const entry = (id: ScreenId, label: string): NavEntry => ({ id, label, href: screenHref(id), active: id === active, count: counts[id] });
  const visible = SCREENS.filter((s) => canSee(roles, s.id) && !s.path.includes('[code]'));
  const base = baseNav('vector', { counts: blockCounts(baseCounts, counts) });
  const sections: NavSection[] = [];
  for (const key of ['shipping', 'tracking', 'network', 'admin'] as const) {
    const entries = visible.filter((s) => s.section === key).map((s) => entry(s.id, s.title));
    if (entries.length) sections.push({ key, label: SECTION_LABEL[key], entries, active: entries.some((e) => e.active) });
  }
  return { base, sections };
}

/** Shape of the rail for `railProblem` (Norma 3.4): the common block, one row per section, no selector. */
export const railShape = (nav: { base: BaseNavItem[]; sections: NavSection[] }): RailShape => ({ base: nav.base.length, sections: nav.sections.length });
