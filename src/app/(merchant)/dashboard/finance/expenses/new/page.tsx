import type { Metadata } from "next";
import { vietnamDay } from "@/lib/finance";
import { requireFinancePage } from "../../finance-data";
import { FinanceHeader, FinanceNotice, ownerOnlyNotice } from "../../finance-ui";
import ExpenseForm from "../expense-form";

export const metadata: Metadata = { title: "Thêm khoản chi | GrowDesk" };

export default async function NewExpensePage() {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  return (
    <main className="admin-content fi-page">
      <FinanceHeader title="Thêm khoản chi" active="/dashboard/finance/expenses" description="Khoản chi được trừ vào lợi nhuận ròng của ngày phát sinh." />
      <ExpenseForm storeId={access.store.id} initial={{
        id: null, title: "", amount: null, category: "ingredients", spentOn: vietnamDay(new Date()), note: "", receiptPath: null, receiptUrl: null,
      }} />
    </main>
  );
}
