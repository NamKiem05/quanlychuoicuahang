-- Disposable local test. All accounts, settings and licenses roll back.
begin;
insert into auth.users(id,email,raw_app_meta_data) values
 ('af000000-0000-4000-8000-000000000001','theme-platform@example.invalid','{"account_kind":"platform_admin"}'),
 ('af000000-0000-4000-8000-000000000002','theme-owner@example.invalid','{}'),
 ('af000000-0000-4000-8000-000000000003','theme-staff@example.invalid','{}'),
 ('af000000-0000-4000-8000-000000000004','theme-foreign@example.invalid','{}');
insert into public.platform_admins(user_id) values('af000000-0000-4000-8000-000000000001');
insert into auth.sessions(id,user_id,created_at,refreshed_at)
 select gen_random_uuid(),id,now(),now() from auth.users where id::text like 'af000000-0000-4000-8000-00000000000_';
insert into public.stores(id,name,slug,created_by,status) values
 ('af000000-0000-4000-8000-000000000010','Theme Store','theme-staff-fixture','af000000-0000-4000-8000-000000000002','active'),
 ('af000000-0000-4000-8000-000000000020','Other Store','theme-foreign-fixture','af000000-0000-4000-8000-000000000004','active');
insert into public.store_members(store_id,user_id,role) values
 ('af000000-0000-4000-8000-000000000010','af000000-0000-4000-8000-000000000002','owner'),
 ('af000000-0000-4000-8000-000000000010','af000000-0000-4000-8000-000000000003','staff'),
 ('af000000-0000-4000-8000-000000000020','af000000-0000-4000-8000-000000000004','owner');
select set_config('test.theme_sessions',jsonb_object_agg(right(user_id::text,1),jsonb_build_object('sub',user_id,'session_id',id))::text,true)
from auth.sessions where user_id::text like 'af000000-0000-4000-8000-00000000000_';
set local role authenticated;
do $$
declare shop uuid:='af000000-0000-4000-8000-000000000010'; staff uuid:='af000000-0000-4000-8000-000000000003';
 tokens jsonb:=current_setting('test.theme_sessions')::jsonb; theme uuid; release uuid; snap bigint;
 base jsonb:='{"preset":"green","style":"modern","order":["hero","menu","reviews","story"],"hidden":[],"headline":"Original","density":"comfortable","settings":{"font":"system","radius":"soft","width":"standard","columns":[4,3,2]}}';
 custom jsonb:=jsonb_set(base,'{headline}','"Edited"');
begin
 perform set_config('request.jwt.claims',tokens->>'1',true);
 perform public.admin_update_theme_policy(true,null,'{}');
 theme:=public.admin_save_theme(null,0,'Staff fixture','merchant-permissions-test','','general','{}',0,null,base);
 release:=public.admin_publish_theme(theme,0,'1.0.0');
 perform set_config('request.jwt.claims',tokens->>'2',true);
 begin perform public.activate_store_theme(shop,theme);raise exception 'unlicensed activation';exception when insufficient_privilege then null;end;
 perform public.claim_store_theme(shop,theme,release);
 perform public.activate_store_theme(shop,theme);
 select id into strict snap from public.store_theme_config_history where store_id=shop;
 perform public.set_store_theme_staff_permissions(shop,staff,array['view']);
 perform set_config('request.jwt.claims',tokens->>'3',true);
 begin perform public.save_store_theme(shop,theme,0,custom,'draft');raise exception 'unauthorized draft';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',tokens->>'2',true);
 if public.theme_manifest_valid(jsonb_set(base,'{settings,design}','{"primary":"#229944","entrance":"fade"}')) is not true then raise exception 'valid design rejected'; end if;
 if public.theme_manifest_valid(jsonb_set(base,'{settings,design}','{"background":"url(example)"}')) is true then raise exception 'unvalidated CSS accepted'; end if;
 perform public.set_store_theme_staff_permissions(shop,staff,array['view','settings']);
 perform set_config('request.jwt.claims',tokens->>'3',true);
 begin perform public.save_store_theme(shop,theme,0,custom||'{"schemaVersion":2,"pages":[]}'::jsonb,'draft');raise exception 'settings staff edited pages';exception when insufficient_privilege then null;end;
 perform public.save_store_theme(shop,theme,0,custom,'draft');
 if public.get_public_store_theme(shop) is distinct from base then raise exception 'draft leaked';end if;
 begin perform public.publish_store_theme_configuration(shop,theme,1,'test');raise exception 'unauthorized publish';exception when insufficient_privilege then null;end;
 begin perform public.set_store_theme_staff_permissions(shop,staff,array['view','publish']);raise exception 'self grant';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',tokens->>'2',true);
 perform public.publish_store_theme_configuration(shop,theme,1,'Owner release');
 if not exists(select from public.store_theme_config_history where store_id=shop and note='Owner release' and actor=auth.uid()) then raise exception 'missing publication audit';end if;
 perform public.restore_store_theme_configuration(shop,theme,snap,2);
 if public.get_public_store_theme(shop) is distinct from custom then raise exception 'restore changed live site'; end if;
 if (select draft from public.storefront_store_theme where store_id=shop) is distinct from base then raise exception 'restore lost config';end if;
 if (select count(*) from public.store_theme_config_history where store_id=shop)<>3 then raise exception 'history mismatch';end if;
 perform set_config('request.jwt.claims',tokens->>'4',true);
 if exists(select from public.store_theme_config_history where store_id=shop) or exists(select from public.storefront_store_theme where store_id=shop) then raise exception 'cross-store read'; end if;
 begin perform public.restore_store_theme_configuration(shop,theme,snap,3);raise exception 'cross-store restore';exception when insufficient_privilege then null;end;
 begin perform public.save_store_theme(shop,theme,3,custom,'draft');raise exception 'cross-store draft';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims','{}',true);
 begin perform public.publish_store_theme_configuration(shop,theme,3,'guest');raise exception 'anonymous publish';exception when insufficient_privilege then null;end;
end$$;
rollback;
