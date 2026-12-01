# Requêtes inter-applications
Format d'une entrée :
## [YYYY-MM-DD] <app demandeuse> → <cette app> — <titre court>
- Statut : OUVERTE | ACCEPTÉE | REFUSÉE | FAITE
- Demande : (quoi)
- Justification : (pourquoi, impact sur l'app demandeuse)
- Détails techniques : (tables, champs, types, endpoints, exemples)
- Validé par Guillaume le : (date)

> Boîte aux lettres de Vector (Norma, `REGLES.md` § 3) : les autres outils y déposent leurs demandes à Vector. En début de
> session, signaler au propriétaire les entrées OUVERTES ; ne les traiter qu'avec son accord. Les demandes de Vector aux
> autres outils sont rédigées dans `docs/DEMANDES.md`.

## [2026-12-01] Modulus → Vector — DV-1 · Point d'entrée `POST /api/v1/shipment-requests` : création d'une demande d'expédition de pièces de rechange par Modulus (DMO-1)
- Statut : OUVERTE
- Demande : créer le point d'entrée `POST /api/v1/shipment-requests`, appelé par Modulus à l'enregistrement d'une commande de pièces de rechange, qui crée une demande d'expédition d'origine `spare_part` en brouillon (ou soumise, au choix de Vector) avec les contrôles de Vector (`requestOriginCheck` de `src/domain/requests.ts`) ; il **rejoue** : même `sourceRef` (ou même en-tête `Idempotency-Key`) → la demande déjà créée, sans doublon.
- Justification : demande DMO-1 de Vector à Modulus, § 3, et réponse D-3 du propriétaire (30/11/2026) : une pièce de rechange passe par une offre de Modulus, la commande est passée puis expédiée par Vector. Modulus a construit sa file d'envoi (`src/server/integrations/vector/outbox.ts`, tâche `vector-outbox`, `MODULUS_VECTOR` off | simulation | api, `VECTOR_API_URL`, `VECTOR_API_TOKEN`, `VECTOR_API_SECRET`) et attend ce point d'entrée. Sans lui, `MODULUS_VECTOR` reste à `off` ou `simulation` : la demande d'expédition d'une commande de pièces se saisit à la main dans Vector (affaire, offre et numéro de projet contrôlés par leur forme seulement), en s'aidant de `modulus.pub_commandes_pieces` (demande M-4 de Modulus à Matrix).
- Détails techniques :
  - authentification : clé d'un client d'API de Vector en `Authorization: Bearer <clé>`, et / ou signature `X-Modulus-Timestamp` + `X-Modulus-Signature: v1=<hex HMAC-SHA256(secret, "<horodatage>." + corps)>` (convention de la suite) ;
  - corps envoyé par Modulus (`ShipmentRequestPayload` de `src/domain/spare-parts.ts` de Modulus) : `sourceRef` (`modulus:CV-AAAA-NNNN`), `origin` (`spare_part`), `title`, `modulusDeal` (`AF-AAAA-NNNN`), `modulusOffer` (lettre), `orderRef` (n° de commande du client), `chronoNumber` (`ABC-123`, numéro du chrono des projets), `customer` (`code`, `name`), `to` (`siteCode`, `name`, `country`, `city`), `orderedOn`, `neededOn`, `description` (une ligne par article) et `items` (`line`, `article`, `designation`, `quantity`, `unit`) ; **jamais de prix** : la valeur déclarée en douane reste à Vector (question DMO-1-b) ; le site de départ, les dates de mise à disposition et le colisage sont complétés dans Vector ;
  - réponses : `201 { "ref": "<réf. de la demande>" }` à la création ; `200 { "ref": … }` au rejeu (même `sourceRef` ou même `Idempotency-Key`) ; un refus `4xx` avec un code (`chrono_number_taken`, `invalid_site`…) que Modulus garde dans sa file d'envoi ;
  - source : brouillon DV-1 de `docs/DEMANDES.md` du dépôt de Modulus ; réglages par défaut DMO-1-a à DMO-1-d dans `docs/DECISIONS.md` § 4 quater de Modulus. Les colonnes `project_source` = `chrono`, `modulus_deal_ref`, `modulus_offer_letter` existent déjà dans `shipment_requests` de Vector (réponse D-3).
- Validé par Guillaume le : 2026-12-01
