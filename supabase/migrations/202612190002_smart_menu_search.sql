begin;
-- One missing, extra, substituted or transposed letter. Avoid fuzzy matches on short words.
create function public.menu_near_word(a text,b text) returns boolean
language plpgsql immutable strict parallel safe set search_path='' as $$
declare
 n int:=length(a);
 m int:=length(b);
 i int:=1;
begin
 if greatest(n,m)<4 or abs(n-m)>1 or least(n,m)<3 or a !~ '^[a-z]+$' or b !~ '^[a-z]+$' then return false; end if;
 while i<=least(n,m) and substr(a,i,1)=substr(b,i,1) loop i:=i+1; end loop;
 if n>m then return substr(a,i+1)=substr(b,i); end if;
 if m>n then return substr(b,i+1)=substr(a,i); end if;
 return substr(a,i+1)=substr(b,i+1) or
   (substr(a,i,2)=reverse(substr(b,i,2)) and substr(a,i+2)=substr(b,i+2));
end $$;

create function public.menu_match_score(q text, label text, shop text default '') returns integer
language plpgsql immutable strict parallel safe set search_path='' as $$
declare
 part text;
 word text;
 compact text:=replace(q,' ','');
 target text:=replace(label,' ','');
 fuzzy boolean:=false;
 mixed boolean:=false;
 matched boolean:=false;
begin
 if q='' or label='' then return 0; end if;
 if q=label then return 100; end if;
 if compact=target then return 98; end if;
 if starts_with(label,q) then return 94; end if;
 if strpos(label,' '||q)>0 then return 90; end if;
 if length(compact)>=3 and strpos(target,compact)>0 then return 84; end if;
 if strpos(label,q)>0 then return 80; end if;
 if length(compact)>=5 and public.menu_near_word(compact,target) then return 52; end if;
 foreach part in array string_to_array(q,' ') loop
   if strpos(' '||label,' '||part)>0 then matched:=true;
   elsif shop<>'' and strpos(' '||shop,' '||part)>0 then mixed:=true;
   else
     if fuzzy or length(part)<3 then return 0; end if;
     foreach word in array string_to_array(label,' ') loop
       if public.menu_near_word(part,word) then fuzzy:=true; matched:=true; exit; end if;
     end loop;
     if not fuzzy then return 0; end if;
   end if;
 end loop;
 return case when not matched then 0 when fuzzy then 45 when mixed then 70 else 76 end;
end $$;

-- Same visibility as the catalog. Rank before applying the separate store/dish limits.
create function public.search_menu_ranked(p_term text)
returns table(store_id uuid,product_id uuid,score integer)
language sql stable security invoker set search_path='' as $$
 with q as (
   select trim(regexp_replace(public.vn_fold(normalize(left(p_term,80))), '[[:space:][:punct:]]+', ' ', 'g')) term
 ), shops as materialized (
   select s.id,trim(regexp_replace(public.vn_fold(normalize(s.name)), '[[:space:][:punct:]]+', ' ', 'g')) label,
          public.store_open_now(s.accepts_orders,s.order_hours) opened
   from public.stores s where s.status='active'
 ), ranked as materialized (
   select s.id sid,null::uuid pid,public.menu_match_score(q.term,s.label) points,s.opened
   from shops s cross join q where q.term<>''
   union all
   select s.id,p.id,public.menu_match_score(q.term,
     trim(regexp_replace(public.vn_fold(normalize(p.name)), '[[:space:][:punct:]]+', ' ', 'g')),s.label),s.opened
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
revoke all on function public.menu_near_word(text,text),public.menu_match_score(text,text,text),public.search_menu_ranked(text) from public;
grant execute on function public.menu_near_word(text,text),public.menu_match_score(text,text,text),public.search_menu_ranked(text) to anon,authenticated;
commit;
