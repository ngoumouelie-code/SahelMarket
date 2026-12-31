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

## Architecture MVP retenue

Pour éviter une dépendance fragile pendant la validation terrain, le frontend MVP utilise Supabase Auth, RLS et les fonctions SQL transactionnelles pour les opérations commerciales. FastAPI reste disponible comme couche métier préparée, mais n'est pas encore une dépendance obligatoire du parcours frontend.

Avant l'assistant IA, il faudra choisir entre :

1. conserver Supabase/RPC comme couche transactionnelle du MVP ; ou
2. migrer complètement les opérations vers FastAPI, avec des tests d'intégration et une configuration JWT stable.

L'IA devra utiliser FastAPI pour interpréter et valider ses propositions, même si le MVP commercial conserve temporairement Supabase/RPC.

## Décisions à valider avant les ventes

1. Méthode de valorisation du stock lorsque le prix d'achat varie (coût moyen recommandé pour le MVP).
2. Règles de retour, perte, correction et annulation.
3. Rôles futurs : propriétaire seul au MVP, employés ensuite.
4. Stratégie hors connexion : à traiter après validation du parcours connecté.

