-- Two more platform legal documents, linked from the customer app's settings:
--   operating_rules     → /phap-ly/quy-che-hoat-dong
--   dispute_resolution  → /phap-ly/chinh-sach-giai-quyet-tranh-chap
-- Only the document rows are added; their text is written and published by an admin in
-- Quản trị → Pháp lý, like the other documents. Until then the public page says it is being updated.

alter table public.legal_documents drop constraint legal_documents_document_type_check;
alter table public.legal_documents add constraint legal_documents_document_type_check
  check (document_type in ('terms_of_service', 'privacy_policy', 'payment_policy', 'cookie_policy', 'theme_license',
                           'operating_rules', 'dispute_resolution'));

insert into public.legal_documents (document_type, slug, title, description, requires_acceptance, sort_order) values
  ('operating_rules', 'quy-che-hoat-dong', 'Quy chế hoạt động',
   'Nguyên tắc hoạt động của sàn: quyền và nghĩa vụ của nền tảng, cửa hàng và khách hàng.', false, 60),
  ('dispute_resolution', 'chinh-sach-giai-quyet-tranh-chap', 'Chính sách giải quyết tranh chấp',
   'Cách tiếp nhận khiếu nại và giải quyết tranh chấp giữa khách hàng, cửa hàng và nền tảng.', false, 70)
on conflict do nothing;
