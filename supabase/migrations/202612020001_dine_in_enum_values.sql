-- Dine-in ordering by table QR code, step 1 of 2: new enum values.
-- PostgreSQL cannot use an enum value in the transaction that adds it, so run this file on its own
-- (and let it commit) before 202612020002_dine_in_tables.sql.
--   fulfillment 'dine_in'        : the customer eats at a table of the store.
--   payment     'pay_at_counter' : the table bill is settled at the counter (cash or transfer),
--                                  confirmed by staff with store_settle_table_bill.

alter type public.fulfillment_method add value if not exists 'dine_in';
alter type public.payment_method add value if not exists 'pay_at_counter';
