-- Run only on GrowDesk Test after 202611300011_store_social_links.sql; everything is rolled back.
-- Checks: the Zalo / Facebook columns accept canonical links and refuse other sites and scripts.
begin;
do $$
declare
  target uuid;
  refused boolean;
  bad text;
begin
  select id into target from public.stores order by created_at limit 1;
  if target is null then raise exception 'no store to test with'; end if;

  update public.stores set zalo_url = 'https://zalo.me/0901234567', facebook_url = 'https://www.facebook.com/minoquan' where id = target;
  update public.stores set facebook_url = 'https://www.facebook.com/profile.php?id=1000123' where id = target;

  foreach bad in array array['javascript:alert(1)', 'https://evil.com/zalo.me', 'http://zalo.me/0901234567'] loop
    refused := false;
    begin update public.stores set zalo_url = bad where id = target;
    exception when check_violation then refused := true; end;
    if not refused then raise exception 'zalo_url accepted %', bad; end if;
  end loop;

  foreach bad in array array['javascript:alert(1)', 'https://facebook.com.evil.com/x', 'https://evil.com/facebook.com/x'] loop
    refused := false;
    begin update public.stores set facebook_url = bad where id = target;
    exception when check_violation then refused := true; end;
    if not refused then raise exception 'facebook_url accepted %', bad; end if;
  end loop;
end; $$;
rollback;
