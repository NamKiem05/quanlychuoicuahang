import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { financeReceiptBucket } from "@/lib/finance";
import { financeErrorText, financeFailure, requireFinancePage } from "../../finance-data";
import { FinanceHeader, FinanceNotice, ownerOnlyNotice } from "../../finance-ui";
import ExpenseForm from "../expense-form";

export const metadata: Metadata = { title: "Sửa khoản chi | GrowDesk" };

type Expense = { id: string; title: string; amount_vnd: number; category: string; spent_on: string; note: string; receipt_path: string | null };

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const header = <FinanceHeader title="Sửa khoản chi" active="/dashboard/finance/expenses" description="Mọi thay đổi được ghi vào Lịch sử thay đổi của quán." />;
  const { data, error } = await supabase.rpc("finance_expense", { p_store: store.id, p_id: id });
  if (error) return <main className="admin-content ui-page fi-page">{header}<p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[financeFailure(error)]}</p></main>;
  if (!data) notFound();
  const expense = data as Expense;
  const receiptUrl = expense.receipt_path
    ? (await supabase.storage.from(financeReceiptBucket).createSignedUrl(expense.receipt_path, 600)).data?.signedUrl ?? null
    : null;
  return (
    <main className="admin-content ui-page fi-page">
      {header}
      <ExpenseForm storeId={store.id} initial={{
        id: expense.id, title: expense.title, amount: Number(expense.amount_vnd), category: expense.category, spentOn: expense.spent_on,
        note: expense.note, receiptPath: expense.receipt_path, receiptUrl,
      }} />
    </main>
  );
}
