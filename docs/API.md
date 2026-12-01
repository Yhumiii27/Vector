# API de Vector pour les autres outils

Norma § 5 : un autre outil de la suite écrit dans Vector **par cette API**, jamais dans le schéma `vector`. Première route :
`POST /api/v1/shipment-requests` (demande DV-1 de Modulus, 1er décembre 2026). Code : `src/app/api/v1/shipment-requests/route.ts`
(route), `src/domain/api.ts` (règles pures), `src/server/api/shipment-requests.ts` (écriture), migration
`0003_api_shipment_requests`.

## 1. Authentification

Aucune session : la route est hors du contrôle de connexion (`API_PREFIX` de `src/domain/auth.ts`) et authentifie l'outil
appelant. Chaque outil a une clé et / ou un secret de signature, posés sur le serveur de Vector :

| Variable | Forme | Effet |
| --- | --- | --- |
| `VECTOR_API_TOKENS` | `modulus=<clé>` (paires séparées par des virgules) | l'outil doit présenter `Authorization: Bearer <clé>` |
| `VECTOR_API_SECRETS` | `modulus=<secret>` | l'outil doit signer le corps : `X-Modulus-Timestamp: <secondes Unix>` et `X-Modulus-Signature: v1=<hex HMAC-SHA256(secret, "<horodatage>." + corps brut)>` (convention de la suite), à 5 minutes au plus de l'horloge de Vector |

- Outils admis : liste fermée `API_TOOLS` (`modulus`), contrôlée aussi par la base. Clé et secret : 16 caractères au moins, sans
  espace ni virgule ; une valeur invalide arrête le serveur en production. Ils ne sont jamais écrits dans le journal (masqués).
- Un outil qui a les deux doit présenter les deux. Aucun outil configuré : l'API est fermée (`503 api_disabled`).
- Clé inconnue, absente, signature fausse ou trop ancienne : `401 unauthorized` (même message dans tous les cas).
- Pas encore de limite de débit : Vector n'en a pas ; l'API n'est ouverte qu'aux outils configurés.

## 2. `POST /api/v1/shipment-requests`

Crée une demande d'expédition **de pièces de rechange** (origine `spare_part`, réponse D-3 du propriétaire), **soumise** : elle
arrive dans « À trier » de l'écran Demandes, avec « Créée par Modulus » et le client. Le demandeur est le compte de service de
l'outil (« Modulus (API) », `api.modulus@vector.invalid`, inactif : il ne se connecte jamais).

Corps (`Content-Type: application/json`, 256 Kio au plus ; `ShipmentRequestPayload` de `src/domain/spare-parts.ts` de Modulus) :

| Champ | Contrôle |
| --- | --- |
| `sourceRef` | `"<outil>:<référence>"`, ex. `modulus:CV-2026-0007` ; commence par le nom de l'outil appelant |
| `origin` | `spare_part` seulement |
| `title` | 1 à 200 caractères |
| `modulusDeal`, `modulusOffer` | `AF-AAAA-NNNN` ; une lettre (facultative) |
| `orderRef` | n° de commande du client (facultatif, 60 caractères) |
| `chronoNumber` | `ABC-123` (chrono des projets) ; refusé s'il est un projet de `keystone.pub_projets` quand la vue est lisible, et, avec `VECTOR_KEYSTONE_CHRONO` = `simulation` ou `views`, s'il n'est pas réservé dans `keystone.pub_numeros_projets` (DK-3, `docs/spec/05-echanges.md` § 2 bis) |
| `customer` | `code` (facultatif), `name` |
| `to` | `siteCode` (un site de Vector, sinon l'adresse `name`, `city` est prise), `name`, `country` (ISO, deux lettres), `city` |
| `orderedOn`, `neededOn` | `AAAA-MM-JJ` ; sans `neededOn` : date de mise à disposition + 30 jours (DV-1-b) |
| `description` | facultative ; sinon une ligne par article |
| `items` | 1 à 500 lignes : `line`, `article`, `designation`, `quantity` (> 0), `unit` |

Aucun prix n'entre par cette route : un champ inconnu (prix, valeur…) est ignoré et n'est pas gardé. La valeur déclarée reste à
Vector (question DMO-1-b de Modulus). Ce que Vector complète : site de départ (`VECTOR_SPARE_PARTS_SITE`, sinon le premier
magasin actif ; DV-1-a), date de mise à disposition (le jour, ou `orderedOn` s'il est plus tard ; ramenée à la date de besoin si
celle-ci est passée), urgence normale, marchandises dangereuses « inconnu », colisage.

En-tête facultatif `Idempotency-Key` (8 à 120 caractères `A-Z a-z 0-9 : . _ -` ; par défaut le `sourceRef`).

## 3. Réponses

| Statut | Corps | Quand |
| --- | --- | --- |
| 201 | `{ "ref": "SR-2026-0076" }` | demande créée |
| 200 | `{ "ref": "SR-2026-0076" }` | rejeu : même `Idempotency-Key` ou même `sourceRef` pour l'outil — la demande déjà créée, sans doublon |
| 400 | `{ "code": "invalid_body" \| "invalid_idempotency_key", "message" }` | JSON illisible, clé d'idempotence mal formée |
| 401 | `{ "code": "unauthorized", "message" }` | authentification refusée |
| 409 | `{ "code": "chrono_number_taken" \| "idempotency_conflict", "message" }` | n° du chrono déjà projet Keystone ; clé ou `sourceRef` déjà pris par une autre demande |
| 413, 415 | `{ "code": "body_too_large" \| "unsupported_media_type" }` | corps trop gros, pas du JSON |
| 422 | `{ "code": "invalid_body" \| "invalid_chrono_number" \| "chrono_number_not_reserved" \| "invalid_modulus_deal" \| "invalid_site" \| "invalid_request" \| "source_mismatch", "message" }` | règle de Vector (`requestOriginCheck` de `src/domain/requests.ts`) ou champ invalide |
| 503 | `{ "code": "api_disabled" \| "no_departure_site" \| "keystone_unavailable", "message" }` | API fermée, aucun site de départ, chrono de Keystone illisible (source indisponible) : à rejouer plus tard |

Un `4xx` est un refus que l'appelant garde (Modulus : file d'envoi, état « refusée ») ; `503` et `5xx` se rejouent.

## 4. Ce que Vector garde

- `shipment_requests` : `source_tool`, `source_ref` (unique par outil), `customer_code`, `customer_name` (colonnes en fin de table).
- `api_calls` : une ligne par demande créée (outil, clé d'idempotence, `sourceRef`, corps reçu sans champ inconnu, reçu le) ;
  jamais modifiée.
- Une ligne du journal (domaine « Requests », acteur « Modulus (API) »).

## 5. Mettre Modulus en service

Sur le serveur de Vector : `VECTOR_API_TOKENS=modulus=<clé>` et / ou `VECTOR_API_SECRETS=modulus=<secret>`, et
`VECTOR_SPARE_PARTS_SITE=<code du magasin de pièces>`. Sur le serveur de Modulus : `MODULUS_VECTOR=api`,
`VECTOR_API_URL=<adresse de Vector>`, `VECTOR_API_TOKEN=<la même clé>` et / ou `VECTOR_API_SECRET=<le même secret>`. Les deux
valeurs se génèrent une fois (`openssl rand -base64 32`) et se posent dans `/etc/atrium/vector.env` et `/etc/atrium/modulus.env`,
jamais dans un dépôt.
