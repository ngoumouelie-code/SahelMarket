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

L'API expose `GET http://localhost:8000/health`.

## API métier

L'API utilise `DATABASE_URL` et `SUPABASE_URL` dans le `.env` racine. `SUPABASE_JWT_SECRET` reste accepté comme compatibilité avec l'ancien secret JWT, mais les projets Supabase utilisant les clés `ECC (P-256)` sont vérifiés automatiquement via le JWKS public. Le paquet `PyJWT[crypto]` est requis pour vérifier les signatures ECC.

- `GET/POST /api/v1/businesses`
- `GET/POST /api/v1/products`
- `PATCH /api/v1/products/{product_id}`
- `POST /api/v1/operations/stock`
- `POST /api/v1/operations/sales`
- `POST /api/v1/operations/expenses`
- `GET /api/v1/reports/dashboard`
- `GET /api/v1/reports/history`
- `POST /api/v1/ai/interpret`
- `POST /api/v1/ai/confirm`

Les routes protégées attendent le jeton Supabase dans `Authorization: Bearer <access_token>`.

## Base de données

Appliquer `database/schema.sql` dans un projet Supabase. Configurer les variables de `.env.example` dans un fichier `.env` local sans committer de secret.

Si le schéma avait déjà été exécuté avant l'ajout des droits SQL, exécuter une seule fois `database/patch_permissions.sql` dans le SQL Editor de Supabase.

Pour activer les entrées de stock et les ventes atomiques, exécuter ensuite une seule fois `database/patch_stock_sales.sql`.

Pour activer les pertes, retours et corrections de stock, exécuter une seule fois `database/patch_stock_corrections.sql`.

## Authentification

Copier `.env.example` vers `.env` à la racine du projet, puis renseigner `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` depuis les réglages API de Supabase. Le frontend utilise uniquement la clé `anon` publique ; la clé `service_role` ne doit jamais être ajoutée au frontend.

