# Checklist avant l'assistant IA

## Fonctionnalités livrées

- [x] Inscription et connexion Supabase.
- [x] Profil utilisateur modifiable.
- [x] Création et modification du commerce.
- [x] Ajout, modification et désactivation logique des produits.
- [x] Entrées de stock.
- [x] Ventes multi-produits atomiques.
- [x] Dépenses opérationnelles.
- [x] Historique et filtres de période.
- [x] Indicateurs calculés à partir des transactions.

## À valider manuellement avant l'IA

- [ ] Exécuter `database/patch_stock_corrections.sql` dans Supabase.
- [ ] Vérifier une vente avec plusieurs produits.
- [ ] Vérifier qu'une vente supérieure au stock est refusée.
- [ ] Vérifier une perte, un retour et une correction positive.
- [ ] Tester deux comptes sur deux commerces distincts.
- [ ] Vérifier qu'aucun commerce ne voit les données d'un autre.
- [ ] Vérifier les filtres aujourd'hui, semaine, mois et période personnalisée.
- [ ] Vérifier le calcul de marge sur plusieurs ventes.

## Contrat IA à préparer ensuite

- L'IA produit uniquement une proposition JSON.
- Le frontend affiche une prévisualisation.
- L'utilisateur confirme explicitement.
- Le backend valide les droits, produit, quantité, prix et stock.
- L'écriture utilise une transaction métier existante.
- Chaque interaction est enregistrée avec son résultat et son statut de confirmation.

