# Livraison 1 — socle et interface complète (24 novembre 2026)

Construite sur les réponses par défaut de `docs/DECISIONS.md` (aucune réponse du propriétaire à cette date), sur un jeu de
démonstration **entièrement fictif**. Branche `claude/quirky-brown-c7af5m` du dépôt `Yhumiii27/vector`.

## 1. Ce qui est construit

| Domaine | Où | Contenu |
| --- | --- | --- |
| Socle | `docs/SOCLE.md` | repris de Clavis `main` ; connexion par Clavis (OpenID Connect) et droits lus dans `clavis.pub_acces` (`VECTOR_ACCESS_FROM_CLAVIS=on`), mode démonstration « Voir en tant que » (8 profils) ; journal en ajout seul ; configuration validée au démarrage ; i18n (anglais source, français par défaut) ; thème `atrium-theme` (Norma 3.0, ancien nom lu à défaut) ; CI |
| Schéma | `src/server/db/schema/`, `drizzle/0000`, `0001` | 26 tables du schéma `vector`, **138 contraintes CHECK** (états, formats SR- / SH- / RFQ- / INC-, pays ISO, devise ISO 4217, SH 6–10 chiffres, ONU, MRN, conteneur ISO 6346, poids et dimensions positifs, cohérences : net ≤ brut, ETD ≤ ETA, motif obligatoire d'une annulation, preuve de livraison d'une expédition livrée…) |
| Règles pures | `src/domain/` (tests `shipping.test.ts`, `auth.test.ts`, `geo.test.ts`, `csv.test.ts`) | états de l'expédition (`shipment-state.ts`), colisage, poids taxable aérien 1:6000 / express 1:5000 / route 1:3 / mer W/M, gabarits et taux de remplissage, colis lourd, synthèse SH, répartition au prorata (`packing.ts`), Incoterms 2020 (`incoterms.ts`), liste des documents par mode / destination / Incoterm / marchandises / paiement, retards, délais des crédits documentaires (`documents.ts`), ETA courante et retards (`eta.ts`), coûts, cours, écarts (`costs.ts`), classement des cotations et règles d'attribution (`quotes.ts`), conformité export (`compliance.ts`), délais de réclamation CMR / Montréal / La Haye-Visby (`claims.ts`), indicateurs et note des transporteurs (`kpi.ts`), carte (`geo.ts`) |
| Écritures | `src/features/shipping/actions.ts` (test `actions.test.ts`) | 28 Server Functions : demande (créer, transmettre, accepter dans une nouvelle expédition ou par groupage, refuser, annuler), expédition (modifier, transitions avec dates réelles, suspendre / reprendre / annuler), colisage (colis, lignes, chargements, validation), appels d'offres, cotations, attribution (seuil et motif), réservation, jalons, douane, conformité (dérogation par la conformité seule, jamais un embargo), documents (référence Codex, génération mise en file pour Codex), incidents et réclamations, coûts et rapprochement (seuil d'écart), partenaires, cours, pays, codes SH, seuils |
| Écrans | `src/app/(app)/` | Accueil, Demandes, Expéditions, fiche d'expédition (Résumé, Colisage, Transport, Suivi, Douane et documents, Incidents, Coûts, Journal), Appels d'offres, Incidents, Transporteurs et transitaires (+ fiche), Douane et conformité, Départs et arrivées (calendrier), Carte des flux (SVG sans tuile), Rapports et exports CSV, Référentiels et seuils, Connecteurs, Journal ; documents imprimables `/print/shipments/<réf>/<document>` |
| Publications | `src/server/publications/definitions.ts` (testées) | requêtes de référence de `vector.pub_expeditions` (contrat R-158 v1 de Keystone repris colonne pour colonne, puis colonnes de Vector), `pub_colis`, `pub_demandes`, `pub_couts_expeditions` — à publier par Matrix (DM-3) |

## 2. Ce qui est simulé

| Connecteur | Comportement | Passe en vrai quand |
| --- | --- | --- |
| Codex (`POST /api/documents`) | file `outbox`, la tâche `outbox` rend une référence `SHP-SIM-…` | DC-1 (type `SHP`, clé d'API) |
| Vigie (incidents de sécurité, marchandises dangereuses) | file `outbox`, marquée envoyée | DV-1 |
| Messagerie (appels d'offres) | file `outbox` | choix du transport par la DSI (D-15) |
| Suivi des transports | tâche `tracking` : remonte les jalons prévus échus (transbordement, entrée au terminal, chargement) | D-14 et accord DSI |
| Keystone, Matrix, Codex en lecture | `keystone.pub_projets` lu s'il est accordé, sinon « source indisponible » ; sites et pays du jeu de démonstration | liens DM-2 |
| Sage | coûts saisis | D-19 |

## 3. Vérifications

`npx next typegen && npm run typecheck && npm run lint && npm test` (28 fichiers, 148 tests, PostgreSQL), `npm run build`, test de
fumée `npm run test:smoke` (38 contrôles : chaque écran, chaque onglet, impression, exports, droits du lecteur et du demandeur)
sur `next start --port 3910` et la base `vector_dev`.

`npm run norma:check` passe depuis Norma 2.1.0, qui inscrit `vector` à son registre (demande DN-1, faite le 24 nov. 2026).
La coque suit ensuite celle de Norma 2.0 (`norma/charte/COQUE.md`, point VE-N01 du reste à faire de Norma).

## 4. Limites connues

- Pas de suppression ni de modification d'un colis ou d'une ligne (ajout seulement) ; pas d'édition d'une demande après sa
  transmission ; pas de répartition manuelle des coûts (règle D-7 calculée, colonne prévue).
- PDF : les documents sont des pages imprimables (le navigateur les enregistre en PDF) ; génération serveur à la livraison 4.
- Pas encore de test de bout en bout dans un navigateur (Playwright) ni de contrôle d'accessibilité automatisé.

## 5. Réponses du propriétaire du 30 novembre 2026

| Sujet | Où | Contenu |
| --- | --- | --- |
| Pièces de rechange par Modulus (D-3) | `src/domain/requests.ts`, `src/features/shipping/actions.ts` (`createRequestAction`), formulaire de demande, `/requests`, fiche d'expédition, migration `0002_spare_parts_modulus` | une demande de pièce de rechange porte l'affaire et l'offre de Modulus (références en lecture seule) et un n° de projet du chrono (`project_source = 'chrono'`) sans projet Keystone ; refus d'un projet Keystone, d'une affaire hors pièce de rechange, d'un n° qui est un projet de `keystone.pub_projets` (quand lisible) ; pas de lien vers Keystone pour un n° du chrono ; `pub_demandes` et `pub_expeditions` suivent (DM-3) ; demandes DMO-1 (Modulus) et DK-3 (Keystone) en brouillon |
| Défauts restants | `src/domain/requests.ts`, `src/domain/compliance.ts`, `src/server/dal/world.ts`, `/shipments` | D-2 (Incoterm d'achat E ou F pour un enlèvement), D-9 (criblage de plus de six mois signalé), T-4 (le demandeur confirme la réception d'une expédition sans projet Keystone), U-3 (les autres expéditions listées sans détail pour un demandeur) |
| Données fictives (DA-1 à DA-8) | `src/server/db/seed/demo.ts` | entreprise fictive « Orvane Industries » ; 14 expéditions (projet, commande d'achat, pièces de rechange par Modulus, retour de site, transfert interne), 20 demandes, incidents, coûts, documents en références Codex ; codes de projet du jeu de Keystone. Une base déjà remplie garde son jeu : le nouveau jeu vient avec une base (un schéma `vector`) vide |

Vérifications : `npx next typegen && npm run typecheck && npm run lint && npm test` (31 fichiers), `npm run norma:check`, `npm run build`
et `npm run test:smoke` sur `next start --port 3912` ; la migration `0002` a aussi été appliquée à une base remplie avec le
jeu de démonstration d'avant (reprise des codes de projet en `keystone`).

## 6. Demande DV-1 de Modulus : création d'une demande par l'API (1er décembre 2026)

| Sujet | Où | Contenu |
| --- | --- | --- |
| `POST /api/v1/shipment-requests` | `src/app/api/v1/shipment-requests/route.ts`, `src/domain/api.ts`, `src/server/api/shipment-requests.ts`, migration `0003_api_shipment_requests`, `docs/API.md` | Modulus crée, à la commande de pièces de rechange, une demande d'origine `spare_part` soumise (n° du chrono, affaire et offre, n° de commande du client, client, destination, articles ; jamais de prix) ; clé (`VECTOR_API_TOKENS`) et / ou signature HMAC (`VECTOR_API_SECRETS`) par outil ; rejeu par `Idempotency-Key` ou `sourceRef` → la même demande (200) ; refus `4xx` avec un code ; ligne `api_calls` et ligne du journal ; « Créée par Modulus » sur l'écran Demandes |
| Choix par défaut | `docs/DECISIONS.md` § 5 | DV-1-a départ (`VECTOR_SPARE_PARTS_SITE`, sinon le premier magasin actif), DV-1-b date de besoin absente = J+30, DV-1-c demande créée soumise |

Vérifications : `npx next typegen && npm run typecheck && npm run lint && npm test` (32 fichiers), `npm run norma:check`,
`npm run build` et `npm run test:smoke` (création et rejeu par l'API avec une clé jetable de la CI).

## 7. Tâches et approbations publiées à la suite (`vector.pub_taches`, 3 décembre 2026)

Contrat commun `norma/contrats/taches-v1.md` (Norma 2.4, décision du propriétaire du 27 nov. 2026, TA-1 à TA-16), phase 1 :
lecture et lien profond, aucune décision depuis un autre outil (`decision_a_distance` faux).

| Sujet | Où | Contenu |
| --- | --- | --- |
| Règles | `src/domain/tasks.ts` (+ test) | six types tirés des files que Vector a déjà, sans règle nouvelle : `request_triage` (approbation : demande soumise, droit `triage`), `rfq_award` (approbation : appel d'offres envoyé avec des offres reçues et aucune attribuée, droit `quote`), `compliance_clearance` (expédition internationale non réservée dont la liste de conformité n'est pas levée, droit `comply`), `documents_late` (documents dus à une étape atteinte, droit `track`), `incident_follow_up` (incident ouvert, ou réclamation envoyée = « en attente », droit `track`), `cost_reconciliation` (lignes facturées non rapprochées, droit `reconcile`). Destinataires : les personnes qui ont le droit ; pour une tâche d'expédition, son coordinateur seul quand il l'a. Titres neutres : références et titre saisi, jamais une valeur, un prix, un coût ni un montant réclamé |
| Projection | table `published_tasks` (migration `0004_published_tasks`, contraintes de format), `src/server/tasks/projection.ts` | réécrite dans la transaction de chaque écriture (`tx` de `src/server/shipping/write.ts`, création par l'API) et par la tâche planifiée `tasks-projection` toutes les 15 minutes ; une tâche fermée reste 30 jours (`faite` avec `approuvee` / `refusee` pour une approbation, ou `annulee`), puis part ; destinataires : personas en démonstration, sinon les accès ouverts de `clavis.pub_acces` (lu dans un point de reprise : illisible = projection laissée telle quelle) |
| Publication | `PUB_TACHES` de `src/server/publications/definitions.ts` (+ test de contrat `rowProblems` de la charte) | seules les lignes d'une personne connue de Clavis (`personne_id`) ; `site` et `filiale` nuls ; liens profonds absolus sur `VECTOR_PUBLIC_URL` (sinon l'origine de `ENTRA_REDIRECT_URI`, sinon `http://localhost:3900`) |
| Reste | `docs/DEMANDES.md` DM-4 (brouillon) | Matrix applique la vue, l'ajoute à `matrix.pub_taches` et pose le lien `vector.pub_taches` → `matrix_app` ; l'écran « Mes tâches » de Vector (tronc commun de la charte) vient ensuite |

## 8. Tronc commun des menus, Mes tâches et Mes approbations (Norma 2.4, 15 décembre 2026)

Décision du propriétaire du 27 novembre 2026 (TA-11, TA-15, TA-16 ; `norma/charte/COQUE.md` § 2 bis).

| Élément | Où | Ce qui est fait |
| --- | --- | --- |
| Bloc commun | `src/components/app/shell/sidebar.tsx`, `nav-model.ts` | `BaseNav` juste sous la recherche ⌘K : Accueil, Mes tâches, Mes approbations, Mes expéditions (`/my/shipments`), Demandes d'expédition (`/requests`, sortie de la section « Expédition », pastille des demandes à trier) ; pastilles `baseCounts` |
| Connecteur | `src/server/integrations/matrix/tasks.ts` | `matrix.pub_taches` filtrée sur la personne Clavis (`personne_id`, `pour_le_compte_de`), `matrix.pub_taches_sources` pour le bandeau ; `VECTOR_SUITE_TASKS` off \| simulation \| views (défaut : simulation en démonstration, off sinon ; simulation refusée avec `VECTOR_SEED=production`) ; vue illisible = bandeau « Matrix : source indisponible », jamais une erreur |
| Tâches de Vector | `src/server/dal/tasks.ts` | lues dans la projection `published_tasks` (clé `user:` en démonstration, `person:` avec Clavis), montrées même si Matrix est illisible (« Cet outil »), sans doublon avec les lignes de Matrix ; la projection est construite dès l'amorçage de la démonstration |
| Pages | `/my/tasks` (liste, kanban, calendrier ; « Toute la suite » / « Cet outil »), `/my/approvals`, `/my/shipments` | composants de la charte ; phase 1 : toute décision se prend dans l'outil propriétaire (lien profond) |
| Accueil | `/` | accueil métier inchangé, plus l'encart « À traiter » (trois premières tâches) vers Mes tâches |
| Traductions | `src/i18n/fr/index.ts` | français de `TACHES_FR` repris ; contexte `#plural` / `#masc` pour « Open » et « All » (conflit avec la charte) |
