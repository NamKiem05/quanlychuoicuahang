begin;

-- Drift found by comparing the test project with supabase/migrations (2026-11-29).

-- 1. 202611280003_theme_block_appearance.sql never ran on the test project, but
--    later migrations already replaced theme_manifest_valid and
--    theme_cart_appearance_valid with versions that call this validator.
--    Re-running 202611280003 would downgrade theme_manifest_valid, so only the
--    missing function is created here (same body as 202611280003).
create or replace function public.theme_block_appearance_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare field record; minimum integer; maximum integer;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for field in select * from jsonb_each(value) loop
  if field.key in ('background','text','button') then
   if jsonb_typeof(field.value) is distinct from 'string' or field.value#>>'{}' !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  else
   case field.key
    when 'maxWidth' then minimum:=240; maximum:=1440;
    when 'minHeight' then minimum:=0; maximum:=720;
    when 'padding' then minimum:=0; maximum:=96;
    when 'radius' then minimum:=0; maximum:=64;
    else return false;
   end case;
   if jsonb_typeof(field.value) is distinct from 'number' or field.value#>>'{}' !~ '^[0-9]{1,4}$' then return false; end if;
   if (field.value#>>'{}')::integer not between minimum and maximum then return false; end if;
  end if;
 end loop;
 return true;
end;
$$;

-- 2. 202611250003_theme_pages.sql revoked this admin RPC from anon; the test
--    project still allowed it (the body rejects non-admins, but keep the boundary).
revoke all on function public.admin_autosave_theme(uuid, integer, jsonb) from public, anon;

-- 3. Store staff decide cancellations; guests never call this RPC. The test project
--    already denies anon, while 202611150008 only revoked PUBLIC, so a fresh project
--    kept anon's default grant. State it explicitly so every project matches.
revoke all on function public.store_decide_order_cancellation(uuid, uuid, boolean) from public, anon;
grant execute on function public.store_decide_order_cancellation(uuid, uuid, boolean) to authenticated;

commit;
