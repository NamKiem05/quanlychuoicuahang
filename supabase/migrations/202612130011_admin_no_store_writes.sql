-- Platform admins look after stores (approve, suspend, edit the public profile, handle reported
-- reviews) but do not run them. Until now the database still let a platform admin add, change or
-- delete a store's dishes, menu categories and promotion codes, change its bank account for
-- transfers, and add or remove its staff, straight through the API (no admin screen does this).
-- These write rules now require the store's own permission only. Reading is unchanged: the permissive
-- "manage_store" policies, which also cover SELECT, are left as they are and the restrictive write
-- policies below shut the admin out of INSERT, UPDATE and DELETE.

-- Dishes and menu categories: menu.manage in that store.
drop policy if exists products_write_menu_permission on public.products;
create policy products_write_menu_permission on public.products as restrictive for insert to authenticated
  with check (public.has_store_permission(store_id, 'menu.manage'));
drop policy if exists products_update_menu_permission on public.products;
create policy products_update_menu_permission on public.products as restrictive for update to authenticated
  using (public.has_store_permission(store_id, 'menu.manage'))
  with check (public.has_store_permission(store_id, 'menu.manage'));
drop policy if exists products_delete_menu_permission on public.products;
create policy products_delete_menu_permission on public.products as restrictive for delete to authenticated
  using (public.has_store_permission(store_id, 'menu.manage'));

drop policy if exists categories_write_menu_permission on public.categories;
create policy categories_write_menu_permission on public.categories as restrictive for insert to authenticated
  with check (public.has_store_permission(store_id, 'menu.manage'));
drop policy if exists categories_update_menu_permission on public.categories;
create policy categories_update_menu_permission on public.categories as restrictive for update to authenticated
  using (public.has_store_permission(store_id, 'menu.manage'))
  with check (public.has_store_permission(store_id, 'menu.manage'));
drop policy if exists categories_delete_menu_permission on public.categories;
create policy categories_delete_menu_permission on public.categories as restrictive for delete to authenticated
  using (public.has_store_permission(store_id, 'menu.manage'));

-- Promotion codes: marketing.manage in that store.
drop policy if exists promotions_write_marketing_permission on public.store_promotions;
create policy promotions_write_marketing_permission on public.store_promotions as restrictive for insert to authenticated
  with check (public.has_store_permission(store_id, 'marketing.manage'));
drop policy if exists promotions_update_marketing_permission on public.store_promotions;
create policy promotions_update_marketing_permission on public.store_promotions as restrictive for update to authenticated
  using (public.has_store_permission(store_id, 'marketing.manage'))
  with check (public.has_store_permission(store_id, 'marketing.manage'));
drop policy if exists promotions_delete_marketing_permission on public.store_promotions;
create policy promotions_delete_marketing_permission on public.store_promotions as restrictive for delete to authenticated
  using (public.has_store_permission(store_id, 'marketing.manage'));

-- The store's bank account for transfers: its owner only.
drop policy if exists store_payment_methods_insert_owner on public.store_payment_methods;
create policy store_payment_methods_insert_owner on public.store_payment_methods for insert to authenticated
  with check ((select public.has_store_role(store_payment_methods.store_id, array['owner'::public.store_member_role])));
drop policy if exists store_payment_methods_update_owner on public.store_payment_methods;
create policy store_payment_methods_update_owner on public.store_payment_methods for update to authenticated
  using ((select public.has_store_role(store_payment_methods.store_id, array['owner'::public.store_member_role])))
  with check ((select public.has_store_role(store_payment_methods.store_id, array['owner'::public.store_member_role])));

-- Staff of a store: its owner (and the creator becoming the first owner).
drop policy if exists store_members_add_related on public.store_members;
create policy store_members_add_related on public.store_members for insert to authenticated
  with check (
    (user_id = (select auth.uid()) and role = 'owner'::public.store_member_role
      and exists (select 1 from public.stores where stores.id = store_members.store_id and stores.created_by = (select auth.uid())))
    or (select public.has_store_role(store_members.store_id, array['owner'::public.store_member_role]))
  );
drop policy if exists store_members_remove_owner on public.store_members;
create policy store_members_remove_owner on public.store_members for delete to authenticated
  using ((select public.has_store_role(store_members.store_id, array['owner'::public.store_member_role])));
drop policy if exists store_members_update_owner on public.store_members;
create policy store_members_update_owner on public.store_members for update to authenticated
  using ((select public.has_store_role(store_members.store_id, array['owner'::public.store_member_role])))
  with check ((select public.has_store_role(store_members.store_id, array['owner'::public.store_member_role])));
