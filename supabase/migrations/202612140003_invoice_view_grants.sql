-- admin_service_invoice_view (2026-12-14): it carried the default grants, so signed-out visitors
-- (anon) had every privilege on it and signed-in users could try to write through it.
-- Nothing leaked: the view is security_invoker and anon cannot read service_invoices or
-- merchant_plan_payments. The grants are trimmed anyway so the view never depends on that alone.
-- Admin pages read it as a signed-in admin, so authenticated keeps SELECT only.
revoke all on public.admin_service_invoice_view from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.admin_service_invoice_view from authenticated;
