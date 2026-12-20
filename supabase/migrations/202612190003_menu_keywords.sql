begin;
create function public.menu_phrase(input text) returns text
language sql immutable parallel safe set search_path='' as $$
 select trim(regexp_replace(public.vn_fold(normalize(input)), '[[:space:][:punct:]]+', ' ', 'g'))
$$;

create table public.menu_keywords (
 id uuid primary key default gen_random_uuid(),
 keyword text not null check(length(keyword)<=80 and length(public.menu_phrase(keyword))>=2),
 phrases text not null check(length(phrases)<=1000 and length(public.menu_phrase(phrases))>=2),
 enabled boolean not null default true
);
create unique index menu_keywords_lookup on public.menu_keywords(replace(public.menu_phrase(keyword),' ',''));
alter table public.menu_keywords enable row level security;
revoke all on public.menu_keywords from public,anon,authenticated;
grant select,insert,update,delete on public.menu_keywords to authenticated;
create policy manage_menu_keywords on public.menu_keywords for all to authenticated
 using ((select public.has_platform_permission('content.manage')))
 with check ((select public.has_platform_permission('content.manage')));

insert into public.menu_keywords(keyword,phrases) values
 ('Đồ ăn nhanh','Gà rán, gà chiên, hamburger, burger, pizza, khoai tây chiên, hot dog'),
 ('Đồ uống','Trà, cà phê, cafe, coffee, nước ép, sinh tố, nước ngọt, nước coca, matcha, soda'),
 ('Ăn sáng','Phở, bún, bánh mì, xôi, cháo, bánh cuốn'),
 ('Ăn vặt','Bánh tráng, nem chua rán, cá viên, khoai tây chiên, chân gà'),
 ('Ăn khuya','Mì, cháo, cơm rang, cơm chiên'),
 ('Đồ ngọt','Bánh kem, chè, kem, bánh ngọt, pudding, tiramisu'),
 ('Món cay','Mì cay, lẩu Thái, gà cay, cay');

-- Keep catalog reads under the caller's RLS. Only expose enabled expansions for one query.
create function public.menu_expansions(input text) returns text[]
language sql stable security definer set search_path='' as $$
 select array_agg(distinct public.menu_phrase(x))
 from public.menu_keywords k cross join lateral unnest(string_to_array(k.phrases,',')) x
 where k.enabled and replace(public.menu_phrase(k.keyword),' ','')=replace(public.menu_phrase(left(input,80)),' ','')
 and length(public.menu_phrase(x))>=2
$$;
revoke all on function public.menu_phrase(text),public.menu_expansions(text) from public;
grant execute on function public.menu_phrase(text),public.menu_expansions(text) to anon,authenticated;

create or replace function public.search_menu_ranked(p_term text)
returns table(store_id uuid,product_id uuid,score integer)
language sql stable security invoker set search_path='' as $$
 with q as materialized (
   select public.menu_phrase(left(p_term,80)) term,public.menu_expansions(p_term) related
 ), shops as materialized (
   select s.id,public.menu_phrase(s.name) label,public.store_open_now(s.accepts_orders,s.order_hours) opened
   from public.stores s where s.status='active'
 ), ranked as materialized (
   select s.id sid,null::uuid pid,public.menu_match_score(q.term,s.label) points,s.opened
   from shops s cross join q where q.term<>''
   union all
   select s.id,p.id,greatest(public.menu_match_score(q.term,public.menu_phrase(p.name),s.label),
     case when q.related is not null and exists(
       select 1 from unnest(q.related) phrase
       where strpos(' '||public.menu_phrase(p.name)||' ',' '||phrase||' ')>0
     ) then 60 else 0 end),s.opened
   from shops s join public.products p on p.store_id=s.id cross join q
   where q.term<>'' and p.status='active' and (p.sold_out_until is null or p.sold_out_until<=now())
     and (p.stock_quantity is null or p.stock_quantity>0)
 ), hits as (
   (select * from ranked where pid is null and points>0 order by opened desc,points desc,sid limit 50)
   union all
   (select * from ranked where pid is not null and points>0 order by opened desc,points desc,pid limit 100)
 )
 select sid,pid,points from hits order by opened desc,points desc,sid,pid;
$$;
commit;
