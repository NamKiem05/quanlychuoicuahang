-- Live updates for the monitoring pages (Supabase Realtime).
--
-- The pages subscribe to new monitor_samples (requests and errors) and to monitor_incidents, and
-- re-render when something arrives. Until now only service_role could read these tables. Realtime
-- checks Row Level Security for every subscriber, so the read policy below decides who receives
-- events: platform admins and staff granted monitoring access (monitor_can_read, 202611260002).
-- Anyone else receives nothing. Nothing can be written from the client.
begin;

grant select on public.monitor_samples, public.monitor_incidents to authenticated;

create policy monitor_samples_read on public.monitor_samples for select to authenticated
  using ((select public.monitor_can_read()));
create policy monitor_incidents_read on public.monitor_incidents for select to authenticated
  using ((select public.monitor_can_read()));

do $$
declare target text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach target in array array['monitor_samples', 'monitor_incidents'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = target
    ) then
      execute format('alter publication supabase_realtime add table public.%I', target);
    end if;
  end loop;
end;
$$;

commit;
