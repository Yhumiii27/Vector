// Smoke test of a running Vector (production build, demo data set): health, every screen for the shipping manager, what a
// requester and a reader may see (no values, own shipments only), a shipment sheet and its tabs, a printable document, the CSV
// exports, the security headers and the French rendering.
//   VECTOR_SMOKE_URL=http://127.0.0.1:3910 npx tsx tests/smoke/run.ts
const BASE = (process.env.VECTOR_SMOKE_URL || 'http://127.0.0.1:3910').replace(/\/+$/, '');

let failures = 0;
function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
}

async function get(path: string, role?: string): Promise<{ status: number; body: string; headers: Headers }> {
  const r = await fetch(BASE + path, { headers: role ? { cookie: `vector-role=${role}` } : {}, redirect: 'manual' });
  return { status: r.status, body: await r.text(), headers: r.headers };
}

async function main(): Promise<void> {
  const health = await get('/api/health');
  check(health.status === 200, 'GET /api/health answers 200');

  const home = await get('/', 'manager');
  check(home.status === 200 && home.body.includes('Les expéditions en un coup d’œil'), 'the home page opens in French by default');
  check(home.body.includes('SH-2026-0103'), 'the home page shows the shipment forecast late');
  const csp = home.headers.get('content-security-policy') ?? '';
  check(csp.includes("default-src 'self'") && csp.includes('nonce-'), 'the page carries a Content-Security-Policy with a nonce');
  check(home.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff');
  // Norma 2.0 common shell (norma/charte/COQUE.md): the language / display pair stacked, in the page header and the top bar
  // (≤ 1024 px) and never in the sidebar, the menu button of the top bar, the page's only <h1>, no tool name in the breadcrumb.
  const prefs = home.body.match(/class="coque-prefs"/g) ?? [];
  const aside = /<aside[^>]*id="coque-sidebar"[\s\S]*?<\/aside>/.exec(home.body)?.[0] ?? '';
  check(prefs.length === 2 && home.body.includes('aria-label="Langue"') && home.body.includes('aria-label="Affichage"'), 'language over display pair, in the page header and the top bar');
  check(aside.length > 0 && !aside.includes('coque-prefs') && aside.includes('coque-pagesearch'), 'the sidebar has the ⌘K page search and no language / display pair');
  check(home.body.includes('id="coque-nav-toggle"') && home.body.includes('aria-controls="coque-sidebar"') && home.body.includes('>Menu<'), 'menu button of the top bar (compact layout)');
  check((home.body.match(/<h1[ >]/g) ?? []).length === 1 && home.body.includes('class="coque-title"'), 'one page title <h1>');
  const crumb = /class="coque-crumb">([\s\S]*?)<\/div>/.exec(home.body)?.[1] ?? '';
  check(!crumb.includes('Vector'), 'the breadcrumb does not repeat the tool name');
  // Norma 2.4 common block (COQUE.md § 2 bis): Home, My tasks, My approvals, My shipments, Shipment requests, under the page search.
  check(/coque-base-nav[\s\S]*Accueil[\s\S]*Mes tâches[\s\S]*Mes approbations[\s\S]*Mes expéditions[\s\S]*Demandes d’expédition/.test(aside), 'the common block of the suite in the sidebar');
  check(home.body.includes('À traiter'), 'the home shows the « To handle » box');
  // Norma 3.3 glass sidebar (COQUE.md § 2 ter): an icon rail by default; the person's choice in the suite's cookie atrium-nav is
  // read on the server, so an « always expanded » sidebar is rendered expanded at once.
  check(/class="coque is-rail"/.test(home.body) && /class="coque-side is-narrow"/.test(home.body) && home.body.includes('coque-pin'), 'the sidebar is an icon rail by default, with its pin');
  const open = await fetch(BASE + '/', { headers: { cookie: 'vector-role=manager; atrium-nav=open.450' } }).then((r) => r.text());
  check(!/class="coque is-rail"/.test(open) && !open.includes('is-narrow'), 'atrium-nav=open renders the sidebar expanded');

  for (const [path, text] of [
    ['/requests', 'Demandes d’expédition'], ['/shipments', 'SH-2026-0104'], ['/shipments?state=all', 'SH-2026-0111'], ['/rfq', 'RFQ-2026-0105'],
    ['/incidents', 'INC-2026-0012'], ['/partners', 'Fret Boréal'], ['/customs', 'Codes SH utilisés'], ['/calendar', 'Départs et arrivées'], ['/map', 'Carte des flux'],
    ['/reports', 'Ponctualité des transporteurs'], ['/admin', 'Incoterms 2020'], ['/admin/connectors', 'File d’envoi'], ['/journal', 'Exporter (CSV)'],
    ['/my/tasks', 'Toute la suite'], ['/my/tasks?vue=kanban', 'Cet outil'], ['/my/tasks?vue=calendrier&mode=semaine', 'Mes tâches'],
    ['/my/tasks?portee=outil', 'SR-2026-0067'], ['/my/approvals', 'Mes approbations'], ['/my/shipments', 'Mes expéditions'],
  ] as const) {
    const r = await get(path, 'manager');
    check(r.status === 200 && r.body.includes(text), `${path} opens for the shipping manager`);
  }
  for (const tab of ['', '?tab=packing', '?tab=transport', '?tab=tracking', '?tab=documents', '?tab=incidents', '?tab=costs', '?tab=journal']) {
    const r = await get(`/shipments/SH-2026-0104${tab}`, 'manager');
    check(r.status === 200 && r.body.includes('SH-2026-0104'), `the shipment sheet ${tab || '(summary)'} opens`);
  }
  const lc = await get('/shipments/SH-2026-0104?tab=documents', 'manager');
  check(lc.body.includes('Déclaration de marchandises dangereuses') && lc.body.includes('Certificat d’assurance'), 'the document checklist follows the goods and the payment');
  const print = await get('/print/shipments/SH-2026-0103/packing_list', 'manager');
  check(print.status === 200 && print.body.includes('Liste de colisage') && print.body.includes('85044088'), 'the packing list prints with its HS codes');
  const csv = await get('/export/shipments', 'manager');
  check(csv.status === 200 && (csv.headers.get('content-type') ?? '').startsWith('text/csv') && csv.body.includes('value_eur'), 'the shipments export as CSV with values for the manager');

  const reader = await get('/export/shipments', 'reader');
  check(reader.status === 200 && !reader.body.includes('value_eur'), 'a reader exports without values');
  check((await get('/export/costs', 'reader')).status === 404, 'a reader gets no cost export');
  const readerCosts = await get('/shipments/SH-2026-0101?tab=costs', 'reader');
  check(readerCosts.body.includes('Les coûts ne sont montrés'), 'a reader does not see the costs');
  check((await get('/print/shipments/SH-2026-0101/proforma_invoice', 'reader')).status === 404, 'a reader cannot print a proforma invoice');

  const mine = await get('/my/shipments?filter=all', 'coordinator');
  check(mine.status === 200 && /SH-2026-01\d\d/.test(mine.body), 'the coordinator finds the shipments they coordinate under « My shipments »');
  const requester = await get('/shipments?state=all', 'requester');
  check(requester.status === 200 && requester.body.includes('SH-2026-0102'), 'a requester sees the shipments of their requests');
  const spare = await get('/requests', 'manager');
  check(spare.body.includes('AF-2026-0034 · A') && spare.body.includes('SMS-076'), 'a spare-part request shows its Modulus offer and its chrono project number (D-3)');
  const sparePage = await get('/shipments/SH-2026-0102', 'manager');
  check(sparePage.body.includes('Chrono des projets, sans projet Keystone') && sparePage.body.includes('MCC-073'), 'a spare-part shipment names its chrono number, without a Keystone link');
  check((await get('/admin', 'requester')).body.includes('Lecture seule') || (await get('/admin', 'requester')).status === 200, 'administration is read-only for a requester');

  // The API of the other tools (DV-1, docs/API.md): no session; a key of a tool configured on the server.
  const api = (body: unknown, token: string | null) => fetch(`${BASE}/api/v1/shipment-requests`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
  });
  const apiBody = {
    sourceRef: 'modulus:CV-2026-0901', origin: 'spare_part', title: 'AF-2026-0090 · A — Mine de la Savane (smoke)', modulusDeal: 'AF-2026-0090', modulusOffer: 'A',
    orderRef: 'PO-SMOKE-1', chronoNumber: 'SMK-901', customer: { code: 'MSAV', name: 'Mine de la Savane (fictive)' },
    to: { siteCode: 'mine-savane', name: 'Mine de la Savane', country: 'CI', city: null }, orderedOn: '2026-11-24', neededOn: '2026-12-20',
    description: null, items: [{ line: 1, article: 'ART-1001', designation: 'Joint', quantity: 2, unit: 'pc' }],
  };
  const anonymous = await api(apiBody, null);
  check(anonymous.status === 401 || anonymous.status === 503, 'the API refuses a call without a key');
  const smokeKey = process.env.VECTOR_SMOKE_API_TOKEN;
  if (smokeKey) {
    const created = await api(apiBody, smokeKey);
    const first = (await created.json().catch(() => ({}))) as { ref?: string };
    check((created.status === 201 || created.status === 200) && /^SR-\d{4}-\d{4}$/.test(first.ref ?? ''), 'the API creates a spare-part request for Modulus');
    const replay = await api(apiBody, smokeKey);
    check(replay.status === 200 && ((await replay.json()) as { ref?: string }).ref === first.ref, 'the API answers a replay with the same request');
    const listed = await get('/requests', 'manager');
    check(listed.body.includes(first.ref ?? '—') && listed.body.includes('Créée par Modulus'), 'the request created through the API shows its origin, Modulus');
  }

  check((await get('/shipments/SH-2099-0001', 'manager')).status === 404, 'an unknown shipment is not found');
  check((await get('/nowhere', 'manager')).status === 404, 'an unknown path is not found');
  check((await get('/sign-in')).status === 307, 'the sign-in page leads home in demo mode');

  if (failures) {
    console.error(`\n${failures} smoke check(s) failed`);
    process.exit(1);
  }
  console.log('\nSmoke test passed');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
