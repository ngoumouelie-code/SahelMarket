# Démarrage développeur

## Frontend

```powershell
npm install
npm run dev
```

Le frontend est disponible sur `http://localhost:5173`.

## Backend

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
uvicorn backend.app.main:app --reload --port 8000
```

L'API expose `GET http://localhost:8000/health` (documentation interactive sur `http://localhost:8000/docs`).

## Tests backend

```powershell
.\.venv\Scripts\python.exe -m pytest backend\tests -v
```

## API métier (v0.2)

L'API utilise `DATABASE_URL` (avec pool `psycopg_pool` et vraies transactions commit/rollback) et `SUPABASE_URL` dans le `.env` racine. Les jetons Supabase `ECC (P-256)` sont vérifiés automatiquement via le JWKS public (`ES256`/`RS256`) avec compatibilité `HS256`.

### Profil & Commerces
- `GET / PATCH /api/v1/profile`
- `GET / POST /api/v1/businesses`
- `PATCH /api/v1/businesses/{business_id}`

### Produits & Historique des prix
- `GET /api/v1/products?business_id=...&q=...&category=...&low_stock=true&include_inactive=false`
- `GET /api/v1/products/meta?business_id=...` (unités standards + décimalité + catégories utilisées)
- `POST /api/v1/products` (prix XAF entiers, quantités entières sauf poids/volume, stock initial tracé)
- `POST /api/v1/products/bulk` (import en lot anti-doublon, prêt pour Google Sheets / CSV)
- `PATCH /api/v1/products/{product_id}` (enregistre automatiquement l'historique des prix)
- `POST /api/v1/products/{product_id}/deactivate`
- `POST /api/v1/products/{product_id}/activate`
- `GET /api/v1/products/{product_id}/price-history?price_type=purchase|sale&start=...&end=...`

### Opérations commerciales (supportent `Idempotency-Key`)
- `POST /api/v1/operations/stock` (réapprovisionnement avec **CMP**, historique des prix et alerte marge)
- `POST /api/v1/operations/stock/adjust` (perte, retour, correction positive/négative)
- `POST /api/v1/operations/sales` (multi-produits atomique, prix négocié optionnel, alertes stock faible)
- `POST /api/v1/operations/sales/{sale_id}/cancel` (annulation logique par extourne)
- `POST /api/v1/operations/expenses`

### Rapports & Exports (prêts pour graphiques et Google Sheets)
- `GET /api/v1/reports/dashboard?business_id=...&period=today|week|month|custom`
- `GET /api/v1/reports/history?business_id=...&period=...&limit=50&offset=0`
- `GET /api/v1/reports/sales/{sale_id}` (détail `sale_items`)
- `GET /api/v1/reports/top-products?business_id=...&period=month&limit=10`
- `GET /api/v1/reports/daily-series?business_id=...&period=month`
- `GET /api/v1/reports/price-changes?business_id=...&price_type=purchase&period=month`
- `GET /api/v1/reports/low-stock?business_id=...`
- `GET /api/v1/exports/{products|sales|expenses|stock_movements|price_history}?business_id=...&format=csv|json`

### Assistant IA hybride gratuit
- `POST /api/v1/ai/interpret` (parseur local FR gratuit → fallback LLM gratuit compatible OpenAI)
- `POST /api/v1/ai/confirm` (confirmation explicite avec ajustements optionnels `items_override`, `use_mentioned_price`)
- `POST /api/v1/ai/{interaction_id}/cancel`
- `GET /api/v1/ai/history?business_id=...&limit=30`

Toutes les routes protégées attendent le jeton Supabase dans `Authorization: Bearer <access_token>`.

## Configuration IA gratuite (0 FCFA)

Le backend fonctionne déjà **sans aucune clé API** grâce au parseur local français pour les opérations et questions courantes. Pour gérer les formulations plus complexes, renseigner dans `.env` l'un des fournisseurs gratuits compatibles OpenAI :

- **Google Gemini Flash (AI Studio, sans carte bancaire)** — recommandé en principal.
- **Groq (sans carte bancaire)** — recommandé en secours (`AI_FALLBACK_*`).
- **OpenRouter (`:free`)** ou **Ollama** (local hors ligne).

Voir `.env.example` pour les URLs et noms de modèles exacts.

## Base de données

Appliquer les scripts SQL dans l'ordre dans le SQL Editor de Supabase :

1. `database/schema.sql`
2. `database/patch_permissions.sql` (si le schéma initial avait déjà été exécuté avant les droits SQL)
3. `database/patch_stock_sales.sql`
4. `database/patch_stock_corrections.sql`
5. `database/patch_backend_v2.sql` (quantités mixtes, historique des prix `product_price_history`, extourne/idempotence, enrichissement `ai_interactions`)

## Authentification frontend

Copier `.env.example` vers `.env` à la racine du projet, puis renseigner `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` depuis les réglages API de Supabase. Le frontend utilise uniquement la clé `anon` publique ; la clé `service_role` ne doit jamais être ajoutée au frontend.
