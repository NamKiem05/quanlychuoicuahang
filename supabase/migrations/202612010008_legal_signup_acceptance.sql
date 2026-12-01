-- Legal documents, part 5: acceptance at signup and the /chap-thuan page.
--
-- * legal_signup_requirements(): the versions a new merchant must accept, for the signup form. The
--   form sends their ids in the user metadata and the trigger from 202612010004 records them.
-- * "chap-thuan" becomes a reserved store slug: /chap-thuan is the page where signed-in users accept
--   new versions, and storefronts live at /<slug>. Run after 202612010003_reserved_store_slugs.sql.
begin;

do $$
begin
  if to_regprocedure('public.is_reserved_store_slug(text)') is null then
    raise exception 'Run 202612010003_reserved_store_slugs.sql before this migration';
  end if;
  -- A store already using the slug would become unreachable: stop and let an admin rename it first.
  if exists (select 1 from public.stores where slug = 'chap-thuan') then
    raise exception 'A store uses the slug "chap-thuan"; rename it before applying this migration';
  end if;
end $$;

create or replace function public.is_reserved_store_slug(candidate text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(coalesce(candidate, '')) = any (array[
    'admin', 'api', 'auth', 'chap-thuan', 'chat', 'customer', 'dashboard', 'demo', 'forgot-password', 'login',
    'merchant-plan', 'phap-ly', 'platform-invitation', 'reset-password', 'select-store',
    'staff-invitations', 'store-host', 'support-tickets', 'track-order', 'www',
    'cart-layout-check', 'closed-notice-check', 'editor-layout-check', 'merchant-badge-check',
    'order-badge-check', 'revenue-layout-check', 'storefront-layout-check', 'style-layout-check',
    'switch-layout-check'
  ]);
$$;

create function public.legal_signup_requirements()
returns table (document_type text, slug text, title text, version_id uuid, version_number integer)
language sql stable security definer set search_path = '' as $$
  select d.document_type, d.slug, v.title, v.id, v.version_number
  from public.legal_documents d
  join public.legal_document_versions v on v.id = public.legal_current_version_id(d.id)
  where d.scope = 'platform' and d.status = 'active' and d.requires_acceptance
  order by d.sort_order;
$$;

revoke all on function public.legal_signup_requirements() from public, anon, authenticated, service_role;
grant execute on function public.legal_signup_requirements() to anon, authenticated;

commit;

-- Rollback: drop function public.legal_signup_requirements(); then re-run the function definition
-- from 202612010003_reserved_store_slugs.sql to drop "chap-thuan" from the reserved slugs.
