# Architecture initiale

## Décisions

- Le frontend React/Vite reste une PWA légère et ne contient aucune règle métier financière.
- FastAPI sera la couche d'API et de validation métier pour les ventes, les stocks, les dépenses et l'IA.
- PostgreSQL/Supabase conserve les données ; RLS fournit une seconde barrière d'isolation.
- Le frontend ne reçoit jamais de clé Supabase `service_role`.
- Les montants sont stockés en `NUMERIC`, jamais en flottants.
- Une proposition produite par l'IA ne peut pas écrire en base sans confirmation et validation backend.

## Première tranche livrée

- Structure frontend/backend/database/documentation.
- Endpoint `/health` pour vérifier que l'API démarre.
- Schéma SQL initial avec relations, index et politiques RLS.
- Variables d'environnement documentées sans secret réel.

## Décisions à valider avant les ventes

1. Méthode de valorisation du stock lorsque le prix d'achat varie (coût moyen recommandé pour le MVP).
2. Règles de retour, perte, correction et annulation.
3. Rôles futurs : propriétaire seul au MVP, employés ensuite.
4. Stratégie hors connexion : à traiter après validation du parcours connecté.

