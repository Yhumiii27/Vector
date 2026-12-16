@norma/REGLES.md

The line above imports the suite's common rules (Norma, versioned copy in `norma/`, `norma/VERSION`): they change in the
`Yhumiii27/Norma` repository only, never here (`npm run norma:check` refuses a modified copy). The rules below are Vector's own.

@AGENTS.md

# Vector — instructions for Claude sessions

Vector (working name, question N-1) is the group's tool for the **shipping manager** (domestic and international
shipments): shipment requests (project, purchase order, spare part, site return), shipments and their packages (crates,
dimensions, weights, HS codes, origin, value, dangerous goods), carriers and forwarders with their performance, RFQs and
award, booking and cut-offs, export customs and compliance (dual use, sanctions), the document checklist and the documents
(filed in Codex, Vector keeps references only), tracking milestones and ETA, incidents and claims, proof of delivery, costs
(estimated, quoted, invoiced, allocation) and KPIs.

## Where the project stands

- **Delivery 0 (framing) is done** (24 Nov 2026): `docs/BENCHMARK.md`, `docs/spec/00`–`07`, `docs/DECISIONS.md` (questions
  with a default answer, applied until answered), `docs/PLAN.md`, `docs/DONNEES.md` + `docs/donnees/*.csv`, `docs/DEMANDES.md`
  (drafts only: nothing is sent to another tool without the owner's « validé »).
- **Delivery 1 (platform and the whole interface on fictitious demo data) is built** (`docs/DELIVERY-1.md`, `docs/SOCLE.md`):
  platform from Clavis `main` `5a6026b`, sign-in through Clavis from Crucible, shell of Norma 2.0 (below); schema `src/server/db/schema/`
  (every column constrained); pure rules `src/domain/` (`shipment-state.ts`, `packing.ts`, `incoterms.ts`, `documents.ts`,
  `eta.ts`, `costs.ts`, `quotes.ts`, `compliance.ts`, `claims.ts`, `kpi.ts`); reads `src/server/dal/world.ts` (`loadWorld`:
  the visibility rule, every figure computed on read); writes `src/features/shipping/actions.ts` (through
  `src/server/shipping/write.ts`); side-panel forms `src/features/shipping/forms.tsx`; reference queries of the publications
  `src/server/publications/definitions.ts`; simulated connectors `src/server/integrations/` (outbox, tracking).
- **Owner's answers of 30 Nov 2026** (`docs/DECISIONS.md` § 2, `docs/DELIVERY-1.md` § 5): D-3 — a spare part comes from a Modulus
  offer and carries a number of the project chrono without a Keystone project (`src/domain/requests.ts`,
  `shipment_requests.project_source` = `keystone` | `chrono`, `modulus_deal_ref`, `modulus_offer_letter`; drafts DMO-1 to Modulus,
  DK-3 to Keystone, which keeps the chrono); every other question « défaut » (D-2, D-9, T-4, U-3 built then); DA-1 to DA-8: the
  beta holds fictitious data only, for the invented company « Orvane Industries » (`DEMO_COMPANY` in `src/server/db/seed/demo.ts`,
  projects with Keystone's demo codes).
- **Common menu block, My tasks, My approvals (Norma 2.4, 15 Dec 2026; `docs/DELIVERY-1.md` § 8)**: `BaseNav` under the ⌘K search
  (Home, My tasks, My approvals, My shipments `/my/shipments`, Shipment requests `/requests`); suite rows read in
  `matrix.pub_taches` by `src/server/integrations/matrix/tasks.ts` (`VECTOR_SUITE_TASKS` off | simulation | views), merged with
  Vector's own projection rows in `src/server/dal/tasks.ts` (`allTasksOf`, no duplicate; « This tool » works when Matrix cannot
  be read); a word Vector translates otherwise than `TACHES_FR` takes a context (`t('Open#plural')`).
- **API for the other tools (request DV-1 of Modulus, done 1 Dec 2026; `docs/API.md`)**: `POST /api/v1/shipment-requests`
  (`src/app/api/v1/shipment-requests/route.ts`, rules `src/domain/api.ts`, write `src/server/api/shipment-requests.ts`): a
  tool of `API_TOOLS` (modulus) authenticated by `VECTOR_API_TOKENS` (Bearer) and / or `VECTOR_API_SECRETS` (HMAC signature
  `X-<Tool>-Timestamp` + `X-<Tool>-Signature`) creates a submitted spare-part request (chrono number, Modulus deal, never a
  price), replayed by `Idempotency-Key` / `sourceRef` (table `api_calls`, `shipment_requests.source_tool` / `source_ref`);
  `/api/v1/` needs no session (`API_PREFIX`). Defaults DV-1-a to DV-1-c in `docs/DECISIONS.md` § 5.
- **Tasks published to the suite (Norma 2.4, contract `norma/contrats/taches-v1.md`, 3 Dec 2026; `docs/DELIVERY-1.md` § 7)**: rules
  `src/domain/tasks.ts` (six types from Vector's own queues), projection `published_tasks` rewritten by `src/server/tasks/projection.ts`
  in every write transaction (`tx` of `write.ts`, the API) and by the job `tasks-projection` (15 min), reference query `pub_taches`
  (draft DM-4 to Matrix); deep links on `VECTOR_PUBLIC_URL`.
- Repository `Yhumiii27/vector` (created by the owner, 24 Nov 2026); delivery 1 is on the branch `claude/quirky-brown-c7af5m`.
- Norma 2.1.0 registers `vector` (request DN-1 done, 24 Nov 2026): `npm run norma:check` passes and runs in CI.
- **Common shell of Norma 2.0** (`norma/charte/COQUE.md`, binding; item VE-N01): `AppShell` + `MobileTopBar` (menu button up
  to 1024 px) in `src/app/(app)/layout.tsx`, `Sidebar` / `PageSearch` / `NavSection` / `NavEntry` of `@norma/charte/ds` in
  `src/components/app/shell/sidebar.tsx`, `PageHeader` of the charter (breadcrumb without "Vector", one 26 px `<h1>`, actions
  with the main one rightmost and the "Actions" menu beyond three, `useHeaderMenu`) in `page-header.tsx`, and the language /
  display pair `PrefsStack` (`prefs.tsx`: FR | EN over dark | light, same size) as the last element of every page header and
  of the top bar, nowhere else. `touch.css` then `coque.css` are imported after `nocturne.css`; period navigation and
  filters go in the header's `toolbar` (`FilterBar`); sizes come from the `--text-*` tokens.
- **One-level bar, Norma 3.4.0** (owner, 16 Dec 2026; `norma/charte/COQUE.md` § 2 quater): fixed bar, common block then one
  `RailSection` per section — Shipments, Tracking (departures and arrivals, map of flows, reports), Partners and customs,
  Administration (`buildNav` in `src/components/app/shell/nav-model.ts`, icons `SECTION_ICONS`; a section of one page is an
  entry), the person alone in the footer; `railProblem` is null for every role (test `nav-model.test.ts`: 10 rows at most).
- **Logo, Norma 2.3.0** (owner, 25 Nov 2026; `norma/charte/COQUE.md` § 8 bis): the brand of the sidebar and of the top bar is the
  charter's `ToolLogo code="vector"` (`@norma/charte/ds/ToolLogo`, 26 px, 20 px in the top bar), also on the pages outside the shell
  (sign-in…); the favicon is `src/app/icon.svg`, a copy of `norma/charte/logos/vector.svg` (checked by `src/app/icon.test.ts`).
- **Atrium suite, Norma 3.1.0** (owner, 27 Nov 2026): the suite is called Atrium and no file names the company; the display
  cookie is `atrium-theme`, read by `getTheme` through `themeFromCookies` (the former name still read when it is missing,
  until Norma 4.0), only the new one written. The shared server's database and host come from `DATABASE_URL` only (today the
  names of before the rename; database `atrium` on host `atrium-postgres` after Matrix's operation): nothing in Vector names them.
- **Glass sidebar, Norma 3.3.1** (owner, 15 Dec 2026; `norma/charte/COQUE.md` § 2 ter): above 1024 px the sidebar is a floating
  glass panel, an icon rail by default that expands over the page when the mouse rests on it and folds when it leaves (a quick
  click on an icon opens the page); the person's choice (pin: auto / always expanded / always collapsed, delay) lives in the
  suite's cookie `atrium-nav`, read on the server by `navPrefFromCookies` and passed to `AppShell` (`nav`) in
  `src/app/(app)/layout.tsx`; the shell's French (`COQUE_FR`) joins `TACHES_FR` in `FR_CHARTER` (`src/i18n/fr/index.ts`).
- Owner's questions and answers (Norma 3.0, REGLES § 3): in Norma's `decisions/vector.json`, answered on the single page
  « Suivi Atrium » https://claude.ai/artifact/Rs7kooJdowShdYUqNS8jQf (collection `answers`); read before each delivery and
  apply the answers to `docs/DECISIONS.md`. Vector's own questionnaire page (`scripts/questionnaire/`) is retired.
- Remaining work: one list for the whole suite in Norma (`reste-a-faire/vector.json` in `Yhumiii27/Norma`), shown on the
  same page; Vector keeps no list of its own.

## Rules specific to Vector

- **Keystone owns projects, BOM, deliverables, site reception and punch items; Vector owns shipments** (transition proposal
  `docs/spec/05-echanges.md` § 4, question T-1). Never modify Keystone or any other repository; requests go to
  `docs/DEMANDES.md`.
- **Codex hosts every document**: Vector stores no file, only Codex references.
- **Computed, never stored**: packing totals, chargeable weight, fill rate, missing documents, delay, current ETA, cost
  variance, carrier scores and KPIs (`src/domain/`).
- **Values and costs** are shown only to the roles of question U-2 (`canSeeValues`).
- **No external call** (tracking APIs, carrier portals, sanctions lists, exchange rates): connectors are simulations or
  outboxes under `src/server/integrations/<tool>/` until the IT department validates them.
- Demo data are fictitious: never a real person, company, mine or project name.
- Ports on the owner's Mac: **3900** (Vector) and **3910** (tests). Never use or kill another tool's port of Norma's registry.
- Commit messages in English.

## Setup and checks

```bash
npm ci && npm run db:local && npm run db:migrate   # .env.local: see .env.example (database vector_dev, PostgreSQL only)
npx next typegen && npm run typecheck && npm run lint && npm test
npm run dev                                         # http://localhost:3900 (demo: "View as")
VECTOR_DIST_DIR=.next-ci npm run build && VECTOR_DIST_DIR=.next-ci npx next start --port 3910 & npm run test:smoke
```
