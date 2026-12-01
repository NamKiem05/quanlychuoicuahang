-- Dine-in ordering: "ban" becomes a reserved store slug. /ban/<qr token> is the page a table QR code
-- opens, and storefronts live at /<slug>, so a store named "ban" would be hidden by it.
-- Same list as 202612010008_legal_signup_acceptance.sql plus 'ban'; keep it in step with
-- src/lib/reserved-store-slugs.ts. Existing stores keep their slug; only new or changed slugs are checked.
begin;

do $$
begin
  if to_regprocedure('public.is_reserved_store_slug(text)') is null then
    raise exception 'Run 202612010003_reserved_store_slugs.sql before this migration';
  end if;
  -- A store already using the slug would become unreachable: stop and let an admin rename it first.
  if exists (select 1 from public.stores where slug = 'ban') then
    raise exception 'A store uses the slug "ban"; rename it before applying this migration';
  end if;
end $$;

create or replace function public.is_reserved_store_slug(candidate text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(coalesce(candidate, '')) = any (array[
    'admin', 'api', 'auth', 'ban', 'chap-thuan', 'chat', 'customer', 'dashboard', 'demo', 'forgot-password', 'login',
    'merchant-plan', 'phap-ly', 'platform-invitation', 'reset-password', 'select-store',
    'staff-invitations', 'store-host', 'support-tickets', 'track-order', 'www',
    'cart-layout-check', 'closed-notice-check', 'editor-layout-check', 'merchant-badge-check',
    'order-badge-check', 'revenue-layout-check', 'storefront-layout-check', 'style-layout-check',
    'switch-layout-check'
  ]);
$$;

commit;
