# SahelMarket AI

> **L'intelligence artificielle au service des petits commerçants et entrepreneurs du Cameroun.**

SahelMarket AI est une application intelligente de gestion commerciale destinée en priorité aux petits commerçants indépendants du Grand Nord camerounais. Elle doit permettre d'enregistrer les ventes, suivre les stocks et les dépenses, consulter les indicateurs financiers et, progressivement, utiliser l'IA pour simplifier la saisie et améliorer les décisions commerciales.

Ce dépôt sert de référence fonctionnelle et technique pour le développement du projet avec **Codex**.

---

## 1. Vision et problématique

De nombreux petits commerçants gèrent encore leur activité avec des cahiers, une calculatrice et leur mémoire. Cela peut provoquer des erreurs de calcul, des pertes d'informations, des ruptures de stock et une mauvaise visibilité sur la rentabilité.

**Problématique :** comment permettre aux petits commerçants camerounais de mieux gérer leurs activités, d'analyser leurs performances et de prendre des décisions commerciales plus pertinentes grâce à l'intelligence artificielle, même avec peu de connaissances informatiques et une connexion Internet limitée ?

### Objectif général

Développer une solution accessible qui améliore la gestion quotidienne des petits commerces grâce à l'intelligence artificielle.

### Objectifs spécifiques

- Digitaliser l'enregistrement des ventes et des dépenses.
- Faciliter le suivi des stocks.
- Automatiser les calculs de recettes, coûts et marges.
- Réduire les erreurs de gestion.
- Permettre la saisie d'opérations en langage naturel.
- Exploiter les données commerciales pour identifier les tendances.
- Fournir progressivement des recommandations utiles aux commerçants.

---

## 2. Public cible et périmètre initial

### Public cible

- Petits commerçants indépendants.
- Gérants de boutiques et d'étals de marché.
- Petites entreprises commerciales.

### Zone pilote

Le projet vise d'abord les réalités du **Grand Nord du Cameroun**, avant une extension possible à d'autres régions.

### Périmètre du MVP

La première version se concentre volontairement sur un seul profil : **le commerçant indépendant qui gère un commerce**.

Le MVP doit couvrir quatre besoins fondamentaux :

1. Enregistrer les ventes.
2. Suivre les produits et les stocks.
3. Enregistrer les dépenses.
4. Comprendre les résultats financiers de base.

Ne pas intégrer dans le MVP initial la gestion complète de l'élevage, la comparaison nationale des prix, les paiements mobiles ou les fonctionnalités avancées de prévision.

---

## 3. Fonctionnalités du MVP

### 3.1 Authentification et profil

L'utilisateur doit pouvoir :

- Créer un compte, se connecter et se déconnecter.
- Modifier les informations de son profil.
- Créer ou renseigner son commerce.
- Utiliser le FCFA (XAF) comme devise par défaut.

### 3.2 Tableau de bord

Afficher au minimum :

- Chiffre d'affaires du jour.
- Dépenses du jour.
- Marge brute estimée.
- Nombre de ventes.
- Nombre de produits enregistrés.
- Alertes de stock faible.

Les chiffres doivent être calculés à partir des données réelles en base de données. Ne pas utiliser de données fictives en production.

### 3.3 Gestion des produits

Fonctions :

- Ajouter, modifier et désactiver/supprimer un produit.
- Rechercher et filtrer les produits.
- Définir le nom, la catégorie et l'unité.
- Définir le prix d'achat, le prix de vente et la quantité disponible.
- Définir un seuil d'alerte de stock.

Champs de base :

| Champ | Exemple |
|---|---|
| Nom | Riz parfumé |
| Catégorie | Alimentaire |
| Prix d'achat unitaire | 18 000 XAF |
| Prix de vente unitaire | 22 000 XAF |
| Quantité en stock | 15 sacs |
| Seuil d'alerte | 5 sacs |

Les prix et les unités doivent être configurables : tous les produits ne se vendent pas nécessairement à la pièce.

### 3.4 Enregistrement des ventes

L'utilisateur sélectionne un ou plusieurs produits, renseigne les quantités et confirme la vente.

Le système doit :

- Calculer le total.
- Enregistrer la vente et ses lignes.
- Enregistrer le prix de vente et le coût unitaire applicable au moment de la transaction.
- Déduire les quantités du stock dans une transaction atomique.
- Mettre à jour les indicateurs du tableau de bord.
- Refuser une vente si le stock disponible est insuffisant.

Exemple : 3 sacs vendus à 22 000 XAF chacun donnent 66 000 XAF de chiffre d'affaires. Si le coût d'achat est de 18 000 XAF par sac, la marge brute de ces articles est de 12 000 XAF.

### 3.5 Gestion des dépenses

Permettre d'enregistrer :

- Le montant.
- La catégorie : transport, loyer, électricité, main-d'œuvre, approvisionnement ou autre.
- Une description facultative.
- La date de l'opération.

Afficher les dépenses par jour, semaine et mois.

**Règle comptable :** les achats de marchandises destinés au stock doivent être distingués des dépenses opérationnelles. Ne pas soustraire automatiquement un achat de stock et le coût des marchandises vendues une seconde fois dans le calcul du résultat.

### 3.6 Gestion des stocks

- Afficher les quantités disponibles.
- Enregistrer les entrées de marchandises.
- Déduire les ventes automatiquement.
- Signaler les stocks sous le seuil défini.
- Conserver l'historique des mouvements.
- Empêcher les stocks négatifs.

### 3.7 Historique et rapports

Permettre de consulter :

- Les ventes et leurs détails.
- Les dépenses.
- Les mouvements de stock.
- Les produits les plus vendus.
- Les recettes et marges par période.

Filtres minimum : aujourd'hui, cette semaine, ce mois et période personnalisée.

---

## 4. Intelligence artificielle du MVP

L'IA doit apporter une capacité réelle au produit et ne pas être simplement un chatbot décoratif.

### 4.1 Assistant de saisie en langage naturel

L'utilisateur pourra écrire ou dicter ultérieurement des phrases comme :

- « J'ai vendu 3 sacs de riz à 22 000 francs chacun. »
- « J'ai dépensé 5 000 francs pour le transport. »
- « J'ai reçu 10 cartons d'huile. »

Pour le MVP, commencer par la saisie textuelle. La saisie vocale pourra être ajoutée après validation du parcours texte.

L'assistant doit :

1. Comprendre l'intention : vente, dépense ou entrée de stock.
2. Extraire les informations utiles.
3. Identifier le produit existant ou signaler qu'il est introuvable.
4. Produire une proposition structurée.
5. Demander confirmation à l'utilisateur.
6. Transmettre l'opération au backend uniquement après confirmation.

Exemple de structure attendue :

```json
{
  "type": "sale",
  "product_name": "Riz parfumé",
  "quantity": 3,
  "unit_price": 22000,
  "currency": "XAF",
  "requires_confirmation": true
}
```

Le JSON est une proposition, pas une autorisation d'écriture. Le backend doit valider les champs, vérifier les droits, retrouver le produit, contrôler le stock et recalculer les montants.

### 4.2 Questions sur l'activité

L'utilisateur pourra demander :

- « Combien ai-je vendu aujourd'hui ? »
- « Quel produit ai-je le plus vendu ? »
- « Combien ai-je dépensé cette semaine ? »
- « Quels produits sont presque épuisés ? »

Les calculs financiers et les agrégations doivent être réalisés par le backend et la base de données. Le modèle de langage peut expliquer les résultats, mais ne doit jamais inventer les chiffres.

### 4.3 Évolutions IA après le MVP

À développer seulement lorsque des données suffisantes et fiables seront disponibles :

- Prévision des ventes.
- Détection des variations inhabituelles.
- Recommandations d'approvisionnement.
- Analyse de tendances de prix collectés auprès de marchés partenaires.
- Saisie vocale.
- Prise en charge progressive du fulfulde et d'autres langues locales.

Ne jamais présenter une prévision comme certaine. Afficher les limites, la période de données utilisée et le niveau de confiance lorsque cela est pertinent.

---

## 5. Architecture technique recommandée

Choix de départ :

| Couche | Technologie |
|---|---|
| Frontend | React + Vite |
| Interface | Tailwind CSS |
| Application | PWA responsive |
| Backend | Python + FastAPI |
| Base de données | PostgreSQL via Supabase |
| Authentification | Supabase Auth |
| IA | API de modèle de langage avec sortie structurée |
| Graphiques | Recharts |
| Versionnement | Git + GitHub |

### Pourquoi une PWA ?

- Utilisable depuis un navigateur.
- Installable sur Android.
- Une seule interface à développer.
- Possibilité d'ajouter un mode hors connexion.
- Coût initial plus faible qu'une application native.

Le mode hors connexion doit être progressif : commencer par la mise en cache de l'interface, puis ajouter une file locale d'opérations en attente et une synchronisation fiable. Les opérations synchronisées doivent éviter les doublons.

### Architecture logique

```mermaid
flowchart TD
    A[Commerçant] --> B[Application PWA React]
    B --> C[API FastAPI]
    C --> D[Authentification]
    C --> E[Services commerciaux]
    C --> F[Service IA]
    D --> G[(Supabase Auth)]
    E --> H[(PostgreSQL)]
    F --> I[Modèle de langage]
    I --> J[Proposition structurée]
    J --> K[Validation backend et confirmation utilisateur]
    K --> H
    H --> L[Tableau de bord et rapports]
    L --> B
```

### Organisation indicative du dépôt

```text
sahelmarket-ai/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── hooks/
│   │   └── types/
│   └── public/
├── backend/
│   ├── app/
│   │   ├── routes/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   ├── ai/
│   │   └── main.py
│   └── requirements.txt
├── database/
│   └── schema.sql
├── documentation/
├── .env.example
└── README.md
```

Cette structure est indicative. Codex peut proposer une organisation équivalente, à condition de conserver une séparation claire entre interface, logique métier, accès aux données et IA.

---

## 6. Modèle de données initial

Tables recommandées :

| Table | Rôle |
|---|---|
| `profiles` | Informations du compte utilisateur |
| `businesses` | Commerces et propriétaires |
| `products` | Produits, prix et seuils |
| `sales` | En-têtes des ventes |
| `sale_items` | Détail des produits vendus |
| `expenses` | Dépenses opérationnelles |
| `stock_movements` | Entrées, sorties et corrections |
| `ai_interactions` | Historique minimal des interactions IA |

### Relations

```mermaid
erDiagram
    PROFILES ||--o{ BUSINESSES : owns
    BUSINESSES ||--o{ PRODUCTS : contains
    BUSINESSES ||--o{ SALES : records
    SALES ||--|{ SALE_ITEMS : includes
    PRODUCTS ||--o{ SALE_ITEMS : sold_as
    BUSINESSES ||--o{ EXPENSES : records
    PRODUCTS ||--o{ STOCK_MOVEMENTS : tracks
    PROFILES ||--o{ AI_INTERACTIONS : creates
```

### Règles de données et de sécurité

- Chaque commerce possède ses données.
- Un utilisateur ne peut accéder qu'aux commerces auxquels il est autorisé.
- Activer et tester les politiques Supabase Row Level Security (RLS).
- Ne jamais exposer la clé `service_role` dans le frontend.
- Utiliser des montants numériques précis, par exemple `NUMERIC(14,2)`, et non des nombres flottants.
- Enregistrer les prix historiques dans `sale_items`.
- Une vente confirmée et la sortie de stock doivent être atomiques.
- Toute correction de stock doit être tracée.
- Préférer l'archivage logique à la suppression d'opérations financières.
- Stocker les dates avec une stratégie cohérente de fuseau horaire.

---

## 7. Exigences non fonctionnelles

### Accessibilité et expérience utilisateur

- Interface en français.
- Design mobile-first.
- Navigation simple, adaptée aux utilisateurs peu familiers avec les outils numériques.
- Boutons et textes lisibles sur petits écrans.
- Formulaires courts et messages d'erreur compréhensibles.
- FCFA (XAF) comme devise par défaut.

### Performance et connectivité

- Pages légères et chargement rapide.
- Pagination des historiques.
- Fonctions commerciales essentielles indépendantes de l'IA.
- Prévoir une synchronisation différée en cas de connexion instable.
- Informer clairement l'utilisateur lorsqu'une opération est en attente de synchronisation.

### Sécurité

- Authentification sécurisée.
- RLS activé sur toutes les tables contenant des données privées.
- Validation des entrées côté backend.
- Secrets conservés dans les variables d'environnement.
- Contrôle d'accès à chaque opération.
- Journalisation des actions sensibles.
- Sauvegardes et procédure de restauration documentées.

---

## 8. Phases de développement

Plan indicatif sur huit semaines pour une petite équipe de deux développeurs. Adapter la durée selon le niveau technique et les disponibilités.

| Phase | Période | Livrable |
|---|---|---|
| 1. Conception | Semaine 1 | Maquettes, architecture, schéma de données |
| 2. MVP commercial | Semaines 2–3 | Application de gestion fonctionnelle |
| 3. IA de base | Semaine 4 | Assistant de saisie textuelle |
| 4. Tests terrain | Semaine 5 | Version corrigée et retours utilisateurs |
| 5. IA avancée | Semaines 6–7 | Première expérimentation prédictive |
| 6. Préparation concours | Semaine 8 | Déploiement, documentation, pitch et vidéo |

### Phase 1 — Préparation et conception

- Définir les parcours utilisateurs.
- Produire les maquettes des écrans.
- Concevoir le schéma PostgreSQL.
- Initialiser Git et GitHub.
- Configurer React, FastAPI et Supabase.

**Livrable :** maquettes, architecture et dépôt initialisé.

### Phase 2 — MVP commercial

Développer dans cet ordre :

1. Authentification et profil.
2. Gestion des produits.
3. Gestion des stocks.
4. Enregistrement des ventes.
5. Gestion des dépenses.
6. Tableau de bord.
7. Historique et filtres.

**Livrable :** application utilisable sans IA.

### Phase 3 — IA de base

- Créer le service d'interprétation des messages.
- Définir un schéma de sortie structuré.
- Valider les propositions côté backend.
- Afficher une prévisualisation à confirmer.
- Enregistrer l'opération seulement après confirmation.

**Livrable :** assistant de saisie commerciale en langage naturel.

### Phase 4 — Tests terrain

- Tester avec des commerçants volontaires.
- Vérifier la compréhension de l'interface.
- Tester les formulations naturelles et les montants.
- Mesurer les erreurs de l'assistant.
- Corriger les problèmes de gestion et de synchronisation.

Collecter les données avec consentement et limiter les informations personnelles.

### Phase 5 — IA avancée

- Constituer un historique de données fiable.
- Étudier les tendances.
- Expérimenter une prévision de ventes.
- Comparer les prédictions aux ventes réellement observées.
- Documenter les limites et les biais.

### Phase 6 — Préparation du concours

Préparer :

- Le code source documenté.
- Le prototype déployé.
- La note conceptuelle de 5 à 15 pages.
- La vidéo de démonstration de 3 min 30 maximum.
- Les résultats des tests et les indicateurs de performance.

---

## 9. Répartition du travail

Pour une équipe de deux personnes :

| Développeur 1 — Frontend | Développeur 2 — Backend et IA |
|---|---|
| Interface React | API FastAPI |
| Design responsive | Modèle de données |
| Tableau de bord | Services commerciaux |
| Formulaires produits et ventes | Gestion des stocks |
| Historique | Intégration IA |
| Tests interface | Tests API et sécurité |

Les deux membres doivent relire les changements de l'autre, participer à la conception et valider ensemble les parcours critiques.

---

## 10. Critères d'acceptation du MVP

Le MVP est considéré comme fonctionnel lorsque :

- Un utilisateur peut créer un compte et accéder à son commerce.
- Il peut créer, modifier et consulter des produits.
- Il peut enregistrer une vente et le stock est correctement diminué.
- Une vente supérieure au stock disponible est refusée.
- Il peut enregistrer une dépense.
- Le tableau de bord affiche des chiffres calculés à partir des transactions.
- Les alertes de stock faible fonctionnent.
- L'assistant comprend une opération simple et propose une structure correcte.
- Aucune opération proposée par l'IA n'est enregistrée sans confirmation.
- Un utilisateur ne peut pas consulter les données d'un autre commerce.

### Indicateurs pilotes à viser

Ces valeurs sont des objectifs de test, pas des résultats acquis :

| Indicateur | Objectif |
|---|---:|
| Commerçants testeurs | 10 à 20 |
| Produits par commerce | 20 minimum |
| Opérations de test | 200 minimum |
| Interprétation correcte de l'IA | 90 % ou plus sur le jeu de test |
| Satisfaction utilisateurs | 80 % ou plus |

Pour évaluer l'IA, constituer un jeu de test annoté manuellement et mesurer séparément la reconnaissance de l'intention, l'extraction des quantités, des prix et des produits.

---

## 11. Risques et mesures préventives

| Risque | Mesure |
|---|---|
| Mauvaise interprétation IA | Prévisualisation et confirmation |
| Données locales insuffisantes | Collecte progressive et consentie |
| Internet instable | Mode hors connexion progressif |
| Erreurs financières | Calculs backend et tests |
| Accès non autorisé | RLS et tests d'isolation |
| Coût des appels IA | Quotas, limitation et suivi des coûts |
| Interface trop complexe | Tests utilisateurs réguliers |
| Prévisions peu fiables | Attendre des données suffisantes et mesurer les erreurs |

---

## 12. Budget indicatif du prototype

Estimation de travail, hors matériel et rémunération :

| Ressource | Estimation |
|---|---:|
| VS Code et GitHub | 0 XAF |
| Supabase et hébergement frontend | 0 XAF au départ, selon quotas |
| API IA | 0 à 15 000 XAF |
| Internet et tests | 10 000 à 20 000 XAF |
| Divers | 5 000 XAF |
| **Total indicatif** | **15 000 à 40 000 XAF** |

Les tarifs, quotas gratuits et conditions des fournisseurs peuvent changer. Vérifier les offres au moment du déploiement.

---

## 13. Évolutions futures

Après validation du MVP :

1. **Assistant vocal multilingue :** français, anglais et langues locales, avec validation des transcriptions.
2. **Market Intelligence :** comparaison des prix collectés auprès de marchés partenaires.
3. **Prédiction commerciale :** estimation de la demande et aide à l'approvisionnement.
4. **Extension à l'élevage :** adaptation à certains besoins des éleveurs et commerçants de bétail.
5. **Mode hors connexion avancé :** file d'attente locale, synchronisation et résolution des conflits.

Ces modules ne doivent pas retarder la livraison du MVP.

---

## 14. Scénario de démonstration

La première démonstration publique doit être courte et concrète :

1. Le commerçant se connecte et ajoute quelques produits.
2. Il enregistre une vente ; le stock diminue automatiquement.
3. Il enregistre une dépense.
4. Le tableau de bord affiche les résultats actualisés.
5. Il écrit à l'assistant : « J'ai vendu 4 cartons d'huile à 12 000 francs chacun. »
6. L'IA extrait les informations et affiche une proposition.
7. Le commerçant confirme ; le backend vérifie et enregistre l'opération.

Cette démonstration prouve la valeur commerciale du produit et l'intégration effective de l'IA.

---

## 15. Consignes de développement pour Codex

Codex doit respecter les règles suivantes pendant toute la réalisation :

1. **Avancer par petites étapes.** Ne pas générer toute l'application en une seule fois.
2. **Lire le code existant avant de le modifier.** Préserver les fonctionnalités déjà validées.
3. **Présenter un plan avant les changements importants.**
4. **Respecter l'architecture** frontend, backend, base de données et IA.
5. **Ne jamais coder de secrets en dur.** Utiliser `.env` et maintenir un `.env.example sans vraies clés.
6. **Ne jamais exposer la clé Supabase `service_role` au frontend.**
7. **Ne pas laisser l'IA écrire directement en base.** Toute opération passe par les validations métier du backend et une confirmation explicite.
8. **Écrire des tests** pour les calculs, ventes, stocks, permissions et interprétations IA.
9. **Ne pas inventer de données de production.** Les données de démonstration doivent être identifiées comme fictives.
10. **Documenter les commandes** d'installation, de lancement, de test et de déploiement.
11. **Vérifier les dépendances et leur compatibilité** avant de les ajouter.
12. **Signaler les décisions à prendre** plutôt que d'inventer des règles métier ambiguës.

### Ordre de travail demandé à Codex

- Étape A : analyser le dépôt et proposer l'architecture initiale.
- Étape B : initialiser le frontend et le backend.
- Étape C : créer le schéma SQL et les politiques RLS.
- Étape D : réaliser l'authentification.
- Étape E : développer produits, stocks, ventes et dépenses.
- Étape F : réaliser le tableau de bord et l'historique.
- Étape G : ajouter l'assistant IA avec confirmation.
- Étape H : tester, documenter et préparer le déploiement.

**Ne passer à l'étape suivante qu'après vérification de la précédente.**

---

## 16. Première tâche à donner à Codex

Copier ce prompt dans Codex après avoir ouvert le dépôt :

> Tu es un ingénieur logiciel senior spécialisé en React, FastAPI, PostgreSQL, Supabase et intégration de modèles d'intelligence artificielle.
>
> Nous développons SahelMarket AI, une application intelligente de gestion commerciale pour les petits commerçants camerounais.
>
> Lis entièrement le README.md et respecte ses exigences fonctionnelles, son architecture et ses consignes de sécurité.
>
> Pour commencer, ne développe pas encore toutes les fonctionnalités. Analyse le dépôt, identifie les éléments manquants et propose un plan concret pour réaliser uniquement la phase 1 : initialisation du projet, architecture, configuration des environnements et conception de la base de données.
>
> Présente les choix techniques, l'arborescence proposée, les dépendances nécessaires et les commandes d'installation. Attends la validation avant d'effectuer des changements importants.
>
> Le projet doit être maintenable, sécurisé, responsive et adapté à une équipe de deux développeurs débutants à intermédiaires.

---

## 17. Vision finale

SahelMarket AI ambitionne de devenir un assistant de gestion et d'intelligence commerciale accessible aux petits commerçants africains.

La priorité est de construire un MVP fiable, facile à utiliser et adapté au terrain. Les capacités prédictives et multilingues viendront ensuite, à mesure que le projet disposera de données locales de qualité.

**Principe directeur : une gestion commerciale fiable d'abord, une intelligence artificielle utile ensuite.**
