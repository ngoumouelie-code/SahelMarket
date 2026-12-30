-- Correctif à exécuter une seule fois après le premier schema.sql.
-- Il ajoute les droits SQL nécessaires aux utilisateurs authentifiés.
-- Les politiques RLS continuent de limiter l'accès aux propres données de l'utilisateur.

grant usage on schema public to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.businesses to authenticated;
grant select, insert, update on public.products to authenticated;
grant select, insert, update on public.sales to authenticated;
grant select, insert, update on public.sale_items to authenticated;
grant select, insert, update on public.expenses to authenticated;
grant select, insert, update on public.stock_movements to authenticated;
grant select, insert, update on public.ai_interactions to authenticated;

