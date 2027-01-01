# Architecture backend et IA (v0.2)

## Principes directeurs

- **Source de vérité métier unique :** FastAPI porte toutes les règles commerciales, financières et IA via une couche `backend/app/services/` partagée entre les routes REST et l'assistant IA.
- **PostgreSQL / Supabase :** stockage transactionnel et barrière d'isolation secondaire via Row Level Security (RLS) sur toutes les tables (y compris `product_price_history`).
- **Transactions réelles & pool de connexions :** `backend/app/db.py` utilise `psycopg_pool` et encapsule chaque requête dans une transaction explicite (`commit` en sortie normale, `rollback` automatique en cas d'exception).
- **Sécurité :** vérification JWT Supabase ECC (`ES256`/`RS256` via JWKS) avec fallback `HS256`, distinction `401`/`503`, clé `service_role` jamais exposée au frontend.

## Règles métier retenues

1. **Prix en FCFA (XAF) :** entiers naturels stricts (`int >= 0`, `> 0` pour les dépenses).
2. **Quantités mixtes (`allow_decimal_quantity`) :**
   - Entiers naturels obligatoires pour les unités discrètes (`sac`, `carton`, `pièce`, `bouteille`, `bidon`, etc.).
   - Jusqu'à 3 décimales autorisées uniquement pour les poids et volumes (`kg`, `g`, `tonne`, `litre`, `cl`, `ml`).
3. **Valorisation du stock & historique des prix :**
   - Réapprovisionnement valorisé en **coût moyen pondéré (CMP)** arrondi à l'entier XAF.
   - Chaque création, modification manuelle ou entrée de stock avec variation de prix est historisée dans `product_price_history` (`old_price`, `new_price`, `effective_unit_cost` fournisseur réel, `reason`).
   - Alerte `margin_warning` si la marge brute passe sous le seuil (`LOW_MARGIN_WARNING_PERCENT`, 10 % par défaut) ou devient négative.
4. **Intégrité comptable & anti-doublons :**
   - Achats de stock (`stock_movements`) strictement séparés des dépenses opérationnelles (`expenses`).
   - `Idempotency-Key` / `client_request_id` optionnel sur les ventes, dépenses et mouvements de stock.
   - Annulation d'une vente par **extourne logique** (`status = 'cancelled'` + mouvement `reversal`), jamais de `DELETE`.
5. **Fuseau horaire :** tous les agrégats (`today`, `week`, `month`, série quotidienne) sont calculés dans le fuseau du commerce (`Africa/Douala` par défaut), jamais en UTC brut.

## Architecture IA hybride gratuite (0 FCFA)

```text
Message utilisateur
   │
   ▼
1. Rate limiter (protection quotas gratuits)
   │
   ▼
2. Parseur local déterministe FR (local_parser.py) — 0 FCFA, hors ligne
   │ (si non reconnu)
   ▼
3. LLM gratuit compatible OpenAI (llm_client.py)
   - Principal (ex. Google Gemini Flash AI Studio)
   - Secours optionnel (ex. Groq / OpenRouter :free / Ollama local)
   - Données minimisées (id, nom, unité, allow_decimal_quantity uniquement)
   │
   ├── Intention "query" ──► Services SQL réels (zéro chiffre inventé) ──► Réponse directe
   │
   └── Intention d'écriture ──► Matching flou (matching.py) + contrôles stock/prix
                                  ──► Proposition `pending` (TTL 30 min)
                                  ──► Confirmation explicite (`POST /ai/confirm`)
                                  ──► Appel direct des services métier transactionnels
```

## Prochaine étape : Frontend & Google Sheets

Les endpoints `/api/v1/products/bulk` et `/api/v1/exports/{dataset}?format=csv|json` sont déjà prêts pour brancher le frontend et la synchronisation Google Sheets sans dupliquer de logique métier.
