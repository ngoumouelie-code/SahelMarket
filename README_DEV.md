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

## Base de données

Appliquer `database/schema.sql` dans un projet Supabase. Configurer les variables de `.env.example` dans un fichier `.env` local sans committer de secret.

Si le schéma avait déjà été exécuté avant l'ajout des droits SQL, exécuter une seule fois `database/patch_permissions.sql` dans le SQL Editor de Supabase.

Pour activer les entrées de stock et les ventes atomiques, exécuter ensuite une seule fois `database/patch_stock_sales.sql`.

## Authentification

Copier `.env.example` vers `.env` à la racine du projet, puis renseigner `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` depuis les réglages API de Supabase. Le frontend utilise uniquement la clé `anon` publique ; la clé `service_role` ne doit jamais être ajoutée au frontend.

