-- Public GrowDesk pages /tinh-nang and /bang-gia: a store must not take these addresses.
-- Same list as src/lib/reserved-store-slugs.ts; the only change from 202612130010 is these two names.
create or replace function public.is_reserved_store_slug(candidate text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(coalesce(candidate, '')) = any (array[
    'admin', 'api', 'auth', 'ban', 'chap-thuan', 'chat', 'customer', 'dashboard', 'demo', 'forgot-password', 'login',
    'merchant-plan', 'phap-ly', 'platform-invitation', 'reset-password', 'select-store',
    'staff-invitations', 'store-host', 'support-tickets', 'track-order', 'www',
    -- Public GrowDesk pages.
    'tinh-nang', 'bang-gia',
    'cart-layout-check', 'closed-notice-check', 'editor-layout-check', 'merchant-badge-check',
    'order-badge-check', 'revenue-layout-check', 'storefront-layout-check', 'style-layout-check',
    'switch-layout-check',
    -- Host names (subdomains of the platform domain).
    'mail', 'email', 'smtp', 'imap', 'pop', 'pop3', 'mx', 'ftp', 'ns1', 'ns2', 'app', 'cdn', 'static',
    'assets', 'img', 'images', 'media', 'status', 'help', 'docs', 'blog', 'm', 'growdesk',
    -- Folders of public files.
    'pwa', 'landing', 'payments', 'sounds', 'support', 'templates', 'checkout-boundaries'
  ]);
$$;
