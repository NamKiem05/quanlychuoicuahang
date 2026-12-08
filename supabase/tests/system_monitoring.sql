begin;
do $$
declare rule uuid; incidents integer;
begin
 if has_table_privilege('authenticated','public.monitor_samples','SELECT') or
 has_function_privilege('anon','public.monitor_evaluate()','EXECUTE') or
 has_function_privilege('authenticated','public.monitor_triage(uuid,text,text,uuid)','EXECUTE') then
 raise exception 'Monitoring access is too broad'; end if;
 insert into public.monitor_rules(name,metric,threshold,window_minutes,cooldown_minutes,severity)
 values('Integration test','api_latency',0,5,10,'high') returning id into rule;
 insert into public.monitor_samples(kind,source,method,status,duration_ms) values
 ('api','test-route','GET',503,50),('api','test-route','GET',503,25),
 ('api','test-route','GET',200,10),('api','test-route','GET',200,10),('api','test-route','GET',200,10); -- the API rules need 5 requests (202612090007)
 if not exists(select from public.monitor_errors where source='test-route' and occurrences>=2) then raise exception 'Error grouping failed';end if;
 perform public.monitor_evaluate();
 perform public.monitor_evaluate();
 select count(*) into incidents from public.monitor_incidents where rule_id=rule;
 if incidents<>1 then raise exception 'Deduplication failed';end if;
 update public.monitor_incidents set status='resolved' where rule_id=rule;
 perform public.monitor_evaluate();
 if (select count(*) from public.monitor_incidents where rule_id=rule)<>1 then raise exception 'Cooldown failed';end if;
end$$;
insert into auth.users(id,email,raw_app_meta_data) values
 ('ef9263b5-a7ab-4055-a110-000000000001','monitor-scope@example.invalid','{"account_kind":"platform_admin"}'),
 ('ef9263b5-a7ab-4055-a110-000000000002','monitor-store@example.invalid','{}'),
 ('ef9263b5-a7ab-4055-a110-000000000003','monitor-full@example.invalid','{"account_kind":"platform_admin"}');
insert into public.platform_admins(user_id) values('ef9263b5-a7ab-4055-a110-000000000003');
set local role authenticated;
do $$ begin
 perform set_config('request.jwt.claims','{"sub":"ef9263b5-a7ab-4055-a110-000000000003"}',true);
 if not public.monitor_can_read() then raise exception 'full admin denied'; end if;
 perform set_config('request.jwt.claims','{"sub":"ef9263b5-a7ab-4055-a110-000000000001"}',true);
 if public.monitor_can_read() then raise exception 'unassigned staff allowed'; end if;
end$$;
reset role;
insert into public.monitor_read_grants(user_id) values ('ef9263b5-a7ab-4055-a110-000000000001'),('ef9263b5-a7ab-4055-a110-000000000002');
set local role authenticated;
do $$ begin
 if not public.monitor_can_read() then raise exception 'assigned staff denied'; end if;
 perform set_config('request.jwt.claims','{"sub":"ef9263b5-a7ab-4055-a110-000000000002"}',true);
 if public.monitor_can_read() then raise exception 'merchant allowed'; end if;
end$$;
rollback;
