begin;

insert into auth.users (id, email, raw_app_meta_data) values
 ('81000000-0000-4000-8000-000000000011', 'page-builder-admin@example.invalid', '{"account_kind":"platform_admin"}'),
 ('81000000-0000-4000-8000-000000000012', 'page-builder-owner@example.invalid', '{}');
insert into public.platform_admins (user_id) values ('81000000-0000-4000-8000-000000000011');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
 ('81000000-0000-4000-8000-000000000021', '81000000-0000-4000-8000-000000000011', now(), now()),
 ('81000000-0000-4000-8000-000000000022', '81000000-0000-4000-8000-000000000012', now(), now());
insert into public.stores (id, name, slug, created_by, status) values
 ('81000000-0000-4000-8000-000000000031', 'Page Builder Test', 'page-builder-acceptance-test', '81000000-0000-4000-8000-000000000012', 'active');
insert into public.store_members (store_id, user_id, role) values
 ('81000000-0000-4000-8000-000000000031', '81000000-0000-4000-8000-000000000012', 'owner');

set local role authenticated;
do $$
declare
 admin_claims constant text := '{"sub":"81000000-0000-4000-8000-000000000011","session_id":"81000000-0000-4000-8000-000000000021"}';
 owner_claims constant text := '{"sub":"81000000-0000-4000-8000-000000000012","session_id":"81000000-0000-4000-8000-000000000022"}';
 shop constant uuid := '81000000-0000-4000-8000-000000000031';
 original constant jsonb := '{"preset":"green","style":"modern","order":["hero","menu","reviews","story"],"hidden":[],"headline":"","density":"comfortable","settings":{"font":"system","radius":"soft","width":"standard","columns":[4,3,2]},"schemaVersion":2,"pages":[{"id":"81000000-0000-4000-8000-000000000001","kind":"custom","slug":"shipping-policy","title":"Shipping Policy","description":"","visible":true,"blocks":[]},{"id":"81000000-0000-4000-8000-000000000002","kind":"cart","slug":"cart","title":"Cart","description":"","visible":true,"blocks":[]}]}';
 builder constant jsonb := '{"type":"custom","props":{"title":"Shipping Policy","body":"Our policy","imageUrl":"","button":"Learn more","href":"/pages/shipping-policy"}}';
 layout jsonb;
 theme uuid;
 release uuid;
 later_release uuid;
 installed_revision integer;
begin
 perform set_config('request.jwt.claims', admin_claims, true);
 perform public.admin_update_theme_policy(true, null, '{}');
 insert into public.storefront_component_templates(name, builder) values ('Acceptance component', builder);
 theme := public.admin_save_theme(null, 0, 'Page Builder acceptance', 'page-builder-fixture', '', 'general', '{}', 0, null, original);
 release := public.admin_publish_theme(theme, 0, '1.0.0');

 perform set_config('request.jwt.claims', owner_claims, true);
 if exists (select 1 from public.storefront_component_templates where name='Acceptance component') then
  raise exception 'merchant could read platform component library';
 end if;
 perform public.claim_store_theme(shop, theme, release);
 perform public.activate_store_theme(shop, theme);

 layout := jsonb_set(original, '{pages,0,blocks}', jsonb_build_array(jsonb_build_object(
  'id', '81000000-0000-4000-8000-000000000003', 'kind', 'announcement', 'title', '', 'copy', '', 'limit', 6, 'hidden', false,
  'builder', builder, 'region', 'sidebar', 'appearance', '{"background":"#eeeeee","button":"#5741d9","maxWidth":640,"radius":8}'::jsonb)));
 layout := jsonb_set(layout, '{pages,0,meta}', '{"columns":"sidebar-left"}');
 layout := jsonb_insert(layout, '{pages,0,blocks,1}', '{"id":"81000000-0000-4000-8000-000000000004","kind":"announcement","title":"","copy":"","limit":6,"hidden":false,"builder":{"type":"hero","props":{"title":"Banner","body":"","button":"","href":""},"parts":{"title":{"fontSize":42,"align":"center"},"image":{"ratio":"16/9"}}}}');
 layout := jsonb_set(layout, '{pages,0,blocks,1,builder,freeLayout}', '{"desktop":{"title":{"x":23,"y":32}},"mobile":{"title":{"x":70,"y":45}}}');
 layout := jsonb_insert(layout, '{pages,0,blocks,2}', '{"id":"81000000-0000-4000-8000-000000000005","kind":"announcement","title":"","copy":"","limit":6,"hidden":false,"builder":{"type":"products","props":{"title":"Products","limit":6},"card":{"image":{"ratio":"4/3"},"price":{"fontSize":18},"badge":{"hidden":true}},"grid":{"desktop":4,"mobile":1,"gap":16}}}');
 layout := jsonb_set(layout, '{pages,1,meta}', '{"cart":{"columns":67,"summary":{"background":"#eeeeee","padding":24},"list":{"radius":8},"labels":{"checkout":"Continue"},"checkout":{"payment":{"title":"Payment options","appearance":{"radius":12}}}}}');
 layout := jsonb_insert(layout, '{pages,2}', '{"id":"81000000-0000-4000-8000-000000000006","kind":"product","slug":"product","title":"Product","description":"","visible":true,"blocks":[],"meta":{"detail":{"gallery":{"ratio":"4/3","position":"right","fit":"contain"},"purchase":{"titleSize":30,"priceSize":22,"options":"stack","appearance":{"radius":8},"buttons":{"button":"#4338ca"}}}}}');
 layout := jsonb_set(layout, '{pages,2,meta,detail,content}', '{"reviewsFirst":true,"description":{"title":"Description","fontSize":19},"reviews":{"title":"Reviews","limit":3,"rating":"score"}}');
 layout := jsonb_insert(layout, '{pages,3}', '{"id":"81000000-0000-4000-8000-000000000007","kind":"home","slug":"home","title":"Home","description":"","visible":true,"blocks":[],"meta":{"retailMenu":{"mode":"custom","align":"center","colors":{"active":"#4338ca"},"links":[{"id":"81000000-0000-4000-8000-000000000008","label":"Policy","kind":"page","target":"81000000-0000-4000-8000-000000000001"}]}}}');
 layout := jsonb_set(layout, '{pages,3,meta,retailBrand}', '{"logoWidth":64,"gap":18,"align":"center","nameSize":26,"nameColor":"#2255aa","showName":false}');
 layout := jsonb_set(layout, '{pages,3,meta,retailCartIcon}', '{"iconSize":30,"iconColor":"#245cc7","badgeColor":"#103a8b","badgeText":"#ffffff","badgeStyle":"square","showLabel":false}');
 perform set_config('request.jwt.claims', admin_claims, true);
 if public.theme_manifest_valid(jsonb_set(layout, '{pages,0,blocks,0,appearance,padding}', '-1')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,1,meta,cart,columns}', '"90-10"')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,1,meta,cart,columns}', '76')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,1,meta,cart,checkout,payment,amount}', '0')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,0,blocks,0,region}', '"unknown"')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,0,blocks,1,builder,parts,title,fontSize}', '73')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,0,blocks,1,builder,freeLayout,desktop,title,x}', '101')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,0,blocks,2,builder,card,price,value}', '0')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,0,blocks,2,builder,grid,mobile}', '5')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,2,meta,detail,purchase,price}', '0')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,2,meta,detail,content,reviews,limit}', '11')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,3,meta,retailMenu,colors,active}', '"red"')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,3,meta,retailBrand,logoWidth}', '97')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,3,meta,retailCartIcon,count}', '99')) is distinct from false
  or public.theme_manifest_valid(jsonb_set(layout, '{pages,0,meta,columns}', '"unknown"')) is distinct from false then
  raise exception 'database accepted an invalid appearance';
 end if;
 if public.admin_autosave_theme(theme, 1, layout) is distinct from 2 then raise exception 'draft revision did not advance'; end if;
 if (select draft from public.storefront_template_catalog where id=theme) is distinct from layout then raise exception 'saved draft differs from submitted layout'; end if;
 if public.get_public_store_theme(shop) is distinct from original then raise exception 'autosave changed the public release'; end if;
 later_release := public.admin_publish_theme(theme, 2, '1.1.0');
 if (select manifest from public.storefront_theme_versions where id=later_release) is distinct from layout
  or public.get_public_store_theme(shop) is distinct from original then
  raise exception 'publication changed the store before the version was applied';
 end if;

 perform set_config('request.jwt.claims', owner_claims, true);
 select revision into strict installed_revision from public.storefront_store_theme
  where store_id=shop and theme_id=theme and is_active;
 if public.apply_store_theme_release(shop, theme, later_release, installed_revision)->>'status' is distinct from 'success' then
  raise exception 'store could not apply the published layout';
 end if;
end $$;

set local role anon;
select set_config('request.jwt.claims', '{}', true);
do $$
declare layout jsonb;
begin
 layout := public.get_public_store_theme('81000000-0000-4000-8000-000000000031');
 if layout#>>'{pages,0,blocks,0,builder,props,title}' is distinct from 'Shipping Policy'
  or layout#>>'{pages,0,blocks,0,appearance,button}' is distinct from '#5741d9'
  or layout#>>'{pages,0,blocks,0,region}' is distinct from 'sidebar'
  or layout#>>'{pages,0,meta,columns}' is distinct from 'sidebar-left'
  or layout#>>'{pages,0,blocks,1,builder,parts,title,fontSize}' is distinct from '42'
  or layout#>>'{pages,0,blocks,1,builder,freeLayout,mobile,title,x}' is distinct from '70'
  or layout#>>'{pages,0,blocks,2,builder,card,image,ratio}' is distinct from '4/3'
  or layout#>>'{pages,0,blocks,2,builder,grid,mobile}' is distinct from '1'
  or layout#>>'{pages,2,meta,detail,gallery,position}' is distinct from 'right'
  or layout#>>'{pages,2,meta,detail,purchase,priceSize}' is distinct from '22'
  or layout#>>'{pages,2,meta,detail,purchase,buttons,button}' is distinct from '#4338ca'
  or layout#>>'{pages,2,meta,detail,content,reviews,rating}' is distinct from 'score'
  or layout#>>'{pages,2,meta,detail,content,reviewsFirst}' is distinct from 'true'
  or layout#>>'{pages,3,meta,retailMenu,links,0,label}' is distinct from 'Policy'
  or layout#>>'{pages,3,meta,retailBrand,logoWidth}' is distinct from '64'
  or layout#>>'{pages,3,meta,retailBrand,showName}' is distinct from 'false'
  or layout#>>'{pages,3,meta,retailCartIcon,badgeStyle}' is distinct from 'square'
  or layout#>>'{pages,1,meta,cart,columns}' is distinct from '67'
  or layout#>>'{pages,1,meta,cart,list,radius}' is distinct from '8'
  or layout#>>'{pages,1,meta,cart,checkout,payment,title}' is distinct from 'Payment options'
  or layout#>>'{pages,1,meta,cart,labels,checkout}' is distinct from 'Continue' then
  raise exception 'guest did not receive the published component and cart appearance';
 end if;
end $$;
rollback;
