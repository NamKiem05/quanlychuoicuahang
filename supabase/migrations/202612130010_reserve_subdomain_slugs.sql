-- Store subdomains (<slug>.growdesk.vn): a store slug must not take a host name the platform uses or
-- will need (mail.growdesk.vn already serves the email provider's tracking links), nor a folder of
-- public/ files. Same list as src/lib/reserved-store-slugs.ts. Existing stores are not affected
-- (none uses these names on prod); the trigger enforce_reserved_store_slug applies it from now on.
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
