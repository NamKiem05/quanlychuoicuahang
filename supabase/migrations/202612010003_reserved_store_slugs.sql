-- Reserved store slugs, enforced for every insert and every slug change.
--
-- Storefronts live at /<slug>, next to the app's own top-level routes. A store whose slug equals
-- a route (e.g. "customer", "support-tickets" or the new legal pages "phap-ly") would never be
-- reachable. Until now the list was checked only inside create_store_with_merchant_plan, was
-- incomplete, and renaming a store in the dashboard skipped it. This trigger covers both paths.
-- Keep the list in step with src/lib/reserved-store-slugs.ts.
-- Existing stores keep their slug; only a new or changed slug is checked.
begin;

create function public.is_reserved_store_slug(candidate text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(coalesce(candidate, '')) = any (array[
    'admin', 'api', 'auth', 'chat', 'customer', 'dashboard', 'demo', 'forgot-password', 'login',
    'merchant-plan', 'phap-ly', 'platform-invitation', 'reset-password', 'select-store',
    'staff-invitations', 'store-host', 'support-tickets', 'track-order', 'www',
    'cart-layout-check', 'closed-notice-check', 'editor-layout-check', 'merchant-badge-check',
    'order-badge-check', 'revenue-layout-check', 'storefront-layout-check', 'style-layout-check',
    'switch-layout-check'
  ]);
$$;

create function public.enforce_reserved_store_slug()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.slug is distinct from old.slug) and public.is_reserved_store_slug(new.slug) then
    raise exception 'reserved_store_slug' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_reserved_store_slug() from public, anon, authenticated;

create trigger enforce_reserved_store_slug before insert or update of slug on public.stores
  for each row execute function public.enforce_reserved_store_slug();

commit;
