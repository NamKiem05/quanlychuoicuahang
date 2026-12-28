-- Checks for 202612280001_security_hardening.sql (the refund account lock is in refund_account.sql).
begin;

do $$
declare
  t text;
  p text;
begin
  foreach t in array array['platform_general_settings', 'platform_payment_settings', 'store_brands', 'store_payment_methods'] loop
    foreach p in array array['insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
      if has_table_privilege('anon', 'public.' || t, p) then raise exception 'anon still has % on %', p, t; end if;
    end loop;
    if not has_table_privilege('anon', 'public.' || t, 'select') then raise exception 'anon lost select on %', t; end if;
    if not has_table_privilege('authenticated', 'public.' || t, 'update') then raise exception 'authenticated lost update on %', t; end if;
  end loop;
  if has_function_privilege('anon', 'public.save_order_refund_account(public.orders, text, text, text)', 'execute') then
    raise exception 'anon can call save_order_refund_account';
  end if;
  raise notice 'security_hardening: all checks passed';
end $$;

rollback;
