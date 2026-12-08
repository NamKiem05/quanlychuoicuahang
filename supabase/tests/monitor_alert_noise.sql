-- monitor_evaluate (202612090007): the API rules ignore 4xx, need 5 requests, and still fire on 3+ 5xx.
-- Runs in a transaction and rolls back; existing rules are disabled and samples cleared inside it.
begin;
do $$
declare rule uuid;
  function_count integer;
begin
  update public.monitor_rules set enabled = false;
  delete from public.monitor_samples;

  -- 1. Error rate: one rejected webhook call (401) is not an incident; 4xx never count.
  insert into public.monitor_rules(name, metric, threshold, window_minutes, cooldown_minutes, severity)
  values ('Noise test error rate', 'api_error_rate', 25, 15, 60, 'high') returning id into rule;
  insert into public.monitor_samples(kind, source, method, status, duration_ms) values ('api', '/noise-test', 'POST', 401, 1);
  perform public.monitor_evaluate();
  if exists (select 1 from public.monitor_incidents where rule_id = rule) then raise exception '1a: single 401 raised an incident'; end if;
  insert into public.monitor_samples(kind, source, method, status, duration_ms)
  select 'api', '/noise-test', 'POST', s, 10 from unnest(array[400, 400, 403, 429, 200, 200]) s;
  perform public.monitor_evaluate();
  if exists (select 1 from public.monitor_incidents where rule_id = rule) then raise exception '1b: 4xx counted as errors'; end if;

  -- 2. Few requests: 2 server errors are not enough, the 3rd raises the incident.
  delete from public.monitor_samples;
  insert into public.monitor_samples(kind, source, method, status, duration_ms) values ('api', '/noise-test', 'POST', 503, 5), ('api', '/noise-test', 'POST', 500, 5);
  perform public.monitor_evaluate();
  if exists (select 1 from public.monitor_incidents where rule_id = rule) then raise exception '2a: 2 server errors raised an incident'; end if;
  insert into public.monitor_samples(kind, source, method, status, duration_ms) values ('api', '/noise-test', 'POST', 502, 5);
  perform public.monitor_evaluate();
  if (select count(*) from public.monitor_incidents where rule_id = rule and observed = 100) <> 1 then raise exception '2b: 3 server errors did not raise an incident'; end if;
  update public.monitor_rules set enabled = false where id = rule;

  -- 3. Enough requests: the rate decides (1/5 = 20% no, 2/5 = 40% yes).
  delete from public.monitor_samples;
  insert into public.monitor_rules(name, metric, threshold, window_minutes, cooldown_minutes, severity)
  values ('Noise test error rate 2', 'api_error_rate', 25, 15, 60, 'high') returning id into rule;
  insert into public.monitor_samples(kind, source, method, status, duration_ms)
  select 'api', '/noise-test', 'POST', s, 10 from unnest(array[503, 200, 200, 200, 200]) s;
  perform public.monitor_evaluate();
  if exists (select 1 from public.monitor_incidents where rule_id = rule) then raise exception '3a: 20%% raised an incident'; end if;
  delete from public.monitor_samples where status = 200 and ctid = (select ctid from public.monitor_samples where status = 200 limit 1);
  insert into public.monitor_samples(kind, source, method, status, duration_ms) values ('api', '/noise-test', 'POST', 500, 10);
  perform public.monitor_evaluate();
  if (select count(*) from public.monitor_incidents where rule_id = rule and observed = 40) <> 1 then raise exception '3b: 40%% of 5 requests did not raise an incident'; end if;
  update public.monitor_rules set enabled = false where id = rule;

  -- 4. Latency: one slow request is not an incident; 5 slow requests are.
  delete from public.monitor_samples;
  insert into public.monitor_rules(name, metric, threshold, window_minutes, cooldown_minutes, severity)
  values ('Noise test latency', 'api_latency', 3000, 15, 60, 'medium') returning id into rule;
  insert into public.monitor_samples(kind, source, method, status, duration_ms) values ('api', '/noise-test', 'POST', 200, 3056);
  perform public.monitor_evaluate();
  if exists (select 1 from public.monitor_incidents where rule_id = rule) then raise exception '4a: one slow request raised an incident'; end if;
  insert into public.monitor_samples(kind, source, method, status, duration_ms)
  select 'api', '/noise-test', 'POST', 200, 4000 from generate_series(1, 4);
  perform public.monitor_evaluate();
  if (select count(*) from public.monitor_incidents where rule_id = rule) <> 1 then raise exception '4b: 5 slow requests did not raise an incident'; end if;

  -- 5. Access unchanged: only service_role may run it, and it is still security definer.
  if has_function_privilege('anon', 'public.monitor_evaluate()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.monitor_evaluate()', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.monitor_evaluate()', 'EXECUTE') then
    raise exception '5: wrong execute grants';
  end if;
  select count(*) into function_count from pg_proc where oid = 'public.monitor_evaluate()'::regprocedure and prosecdef;
  if function_count <> 1 then raise exception '5: not security definer'; end if;
end$$;

select 'monitor_alert_noise: all checks passed' as result;
rollback;
