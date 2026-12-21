-- Seasonal themes: preview a draft on the GrowFood app before publishing.
--
-- The admin scans a QR code on the theme editor; the app, signed in with the admin's own account,
-- calls this function and shows the draft instead of the live theme. Customers never reach a draft:
-- the function checks content.manage itself (seasonal_theme_admin_required) and anon cannot call it.
-- Same shape as get_active_seasonal_theme, so the app reads both the same way.

create or replace function public.get_seasonal_theme_preview(theme_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform public.seasonal_theme_admin_required();
  select jsonb_build_object(
    'theme', jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name, 'kind', t.kind,
      'revision', t.revision, 'config', t.draft, 'preview', true),
    'valid_until', null
  )
  into result
  from public.seasonal_themes t
  where t.id = theme_id;
  if result is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

revoke all on function public.get_seasonal_theme_preview(uuid) from public, anon;
grant execute on function public.get_seasonal_theme_preview(uuid) to authenticated;
