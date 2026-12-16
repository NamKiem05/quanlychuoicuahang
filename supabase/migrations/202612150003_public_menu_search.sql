-- Search for the customer app: a customer types a dish or a store name, with or without Vietnamese
-- accents ("pho" finds "Phở bò tài", "com rang" finds "Cơm rang dưa bò").
--
-- * vn_fold(text): lower case without Vietnamese accents (đ → d). Precomposed (NFC) text, as the
--   apps send it.
-- * search_public_menu(p_term): stores whose name matches (product_id null) and active dishes whose
--   name matches, in active stores. SECURITY INVOKER: the caller's row level security decides what
--   is visible, exactly as when reading stores and products directly. At most 50 stores and 100
--   dishes; the term is cut to 80 characters and matched as plain text (no LIKE wildcards).
begin;

create function public.vn_fold(input text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select translate(
    lower(coalesce(input, '')),
    'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ',
    'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'
  );
$$;

create function public.search_public_menu(p_term text)
returns table (store_id uuid, product_id uuid)
language sql stable security invoker set search_path = '' as $$
  with q as (select public.vn_fold(left(btrim(coalesce(p_term, '')), 80)) as term)
  (
    select s.id, null::uuid
    from public.stores s, q
    where q.term <> '' and s.status = 'active' and strpos(public.vn_fold(s.name), q.term) > 0
    order by s.name
    limit 50
  )
  union all
  (
    select p.store_id, p.id
    from public.products p
    join public.stores s on s.id = p.store_id
    cross join q
    where q.term <> ''
      and s.status = 'active'
      and p.status = 'active'
      and strpos(public.vn_fold(p.name), q.term) > 0
    order by p.name
    limit 100
  );
$$;

revoke all on function public.vn_fold(text) from public;
grant execute on function public.vn_fold(text) to anon, authenticated;
revoke all on function public.search_public_menu(text) from public;
grant execute on function public.search_public_menu(text) to anon, authenticated;

commit;
-- Rollback: drop function public.search_public_menu(text); drop function public.vn_fold(text);
