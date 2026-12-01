-- Legal documents, part 4: the list of a document's versions for its public page ("Các phiên bản").
-- Only published versions already in effect of an active platform document: drafts, scheduled
-- versions, authors and internal events stay private.
begin;

create function public.legal_public_versions(requested_slug text)
returns table (version_number integer, effective_at timestamptz, published_at timestamptz, change_level text, change_summary text)
language sql stable security definer set search_path = '' as $$
  select v.version_number, v.effective_at, v.published_at, v.change_level, v.change_summary
  from public.legal_documents d
  join public.legal_document_versions v on v.document_id = d.id
  where d.scope = 'platform' and d.status = 'active' and d.slug = requested_slug
    and v.status = 'published' and v.effective_at <= now()
  order by v.version_number desc
  limit 100;
$$;

revoke all on function public.legal_public_versions(text) from public, anon, authenticated, service_role;
grant execute on function public.legal_public_versions(text) to anon, authenticated;

commit;

-- Rollback: drop function public.legal_public_versions(text);
