-- Dish photos, category photos and brand logos could never be deleted.
-- Storage only removes an object the caller may both DELETE and SELECT, and product-images had no
-- SELECT policy, so every remove() (old photo after a change, photo of a deleted dish, upload of a
-- failed save) matched nothing and reported success. The files stayed in the bucket.
--
-- This lets a store member with menu.manage see the objects of their own store's folder, which is
-- what remove() needs. The storefront is unaffected: the bucket is public and photos are served by
-- their public URL, which does not go through these policies.

begin;

drop policy if exists product_images_select_menu_permission on storage.objects;
create policy product_images_select_menu_permission on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and public.has_store_folder_permission(name, 'menu.manage'));

commit;

-- Rollback (by hand):
--   drop policy product_images_select_menu_permission on storage.objects;
