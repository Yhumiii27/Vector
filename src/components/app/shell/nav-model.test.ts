import { baseNavProblems } from '@norma/charte/ds/base-nav';
import { describe, expect, it } from 'vitest';
import { SECTION_LABEL } from '@/config/screens';
import { makeT } from '@/i18n/translate';
import SAME from '@/i18n/same-in-french.json';
import { buildNav } from './nav-model';

describe('sidebar model', () => {
  it('a requester sees no administration, a manager sees it all', () => {
    const r = buildNav(['requester'], '/');
    expect(r.sections.map((s) => s.key)).toEqual(['steering', 'shipping']);
    expect(buildNav(['manager'], '/').sections.map((s) => s.key)).toEqual(['steering', 'shipping', 'network', 'analysis', 'admin']);
  });
  it('a shipment sheet keeps "Shipments" active', () => {
    const n = buildNav(['manager'], '/shipments/SH-2026-0001', { shipments: 4 });
    const e = n.sections.find((s) => s.key === 'shipping')!.entries.find((x) => x.id === 'shipments')!;
    expect(e).toMatchObject({ active: true, count: 4 });
  });
  it('the common block of Norma 2.4 comes first: Home, My tasks, My approvals, My shipments, Shipment requests, with the badges', () => {
    const n = buildNav(['requester'], '/my/tasks', { requests: 2 }, { tasks: 3, approvals: 0 });
    expect(baseNavProblems(n.base)).toEqual([]);
    expect(n.base.map((e) => [e.id, e.href])).toEqual([['home', '/'], ['tasks', '/my/tasks'], ['approvals', '/my/approvals'], ['myshipments', '/my/shipments'], ['requests', '/requests']]);
    expect(n.base.find((e) => e.id === 'tasks')!.badge).toBe(3);
    expect(n.base.find((e) => e.id === 'approvals')!.badge).toBeUndefined();
    expect(n.base.find((e) => e.id === 'requests')!.badge).toBe(2);
    const inSections = n.sections.flatMap((s) => s.entries.map((e) => e.id));
    expect(inSections).not.toContain('home');
    expect(inSections).not.toContain('requests');
  });
  it('every section title is translated into French', () => {
    const fr = makeT('fr');
    for (const label of Object.values(SECTION_LABEL)) expect(fr(label) !== label || SAME.strings.includes(label)).toBe(true);
  });
});
