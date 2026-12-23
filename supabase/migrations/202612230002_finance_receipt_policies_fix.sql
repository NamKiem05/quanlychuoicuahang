-- Receipt storage policies from 202612230001 wrote `storage.foldername(name)` inside a subquery on
-- public.stores, so `name` resolved to stores.name (the store's display name) instead of the object
-- path: every upload, read and delete in store-finance-receipts was refused. The object's columns are
-- now qualified as objects.name, as the store-chat-files policies do.
begin;

drop policy if exists store_finance_receipts_read on storage.objects;
drop policy if exists store_finance_receipts_insert on storage.objects;
drop policy if exists store_finance_receipts_delete on storage.objects;

create policy store_finance_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'store-finance-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.finance_can_access(s.id)));
create policy store_finance_receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-finance-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.finance_can_access(s.id)));
create policy store_finance_receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-finance-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.finance_can_access(s.id))
    and not public.finance_receipt_in_use(objects.name));

commit;
