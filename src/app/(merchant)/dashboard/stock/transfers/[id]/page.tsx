import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { formatQuantity } from "@/lib/inventory";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../../stock-ui";

export const metadata: Metadata = { title: "Phiếu điều chuyển | GrowDesk" };

type Transfer = {
  id: string; code: string; transferred_on: string; note: string; from: string | null; to: string | null; created_at: string;
  can_see_cost: boolean; value: number | null; created_by_name: string | null;
  lines: { ingredient_id: string; ingredient: string; code: string; unit_label: string; base_unit: string; quantity: number; base_quantity: number;
    expiry_date: string | null; unit_cost: number | null; value: number | null }[];
};

const messages = { ...stockMessages, created: { text: "Đã ghi phiếu điều chuyển. Tồn hai kho đã được cập nhật.", tone: "success" as const } };

export default async function TransferPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!uuidPattern.test(id)) notFound();
  const access = await requireStockPage(`/dashboard/stock/transfers/${id}`);
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const back = { href: "/dashboard/stock/transfers", label: "Điều chuyển kho" };
  const { data, error } = await supabase.rpc("inventory_transfer", { p_store: store.id, p_id: id });
  if (error?.code === "P0002") notFound();
  if (error || !data) return <StockError header={<StockHeader title="Phiếu điều chuyển" active="/dashboard/stock/transfers" back={back} description="" />} text={stockErrorText[stockFailure(error)]} />;
  const transfer = data as Transfer;
  const notice = messages[(query.message ?? "") as keyof typeof messages];

  return (
    <main className="admin-content fi-page">
      <StockHeader title={`Phiếu điều chuyển ${transfer.code}`} active="/dashboard/stock/transfers" back={back}
        actions={<Link className="fi-button is-ghost" href="/dashboard/stock/transfers?add=1">+ Phiếu điều chuyển mới</Link>}
        description="Phiếu đã ghi không sửa được. Chuyển nhầm thì lập phiếu điều chuyển ngược lại." />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin phiếu">
        <dl className="st-facts">
          <div><dt>Chuyển từ kho</dt><dd>{transfer.from ?? "—"}</dd></div>
          <div><dt>Đến kho</dt><dd>{transfer.to ?? "—"}</dd></div>
          <div><dt>Ngày điều chuyển</dt><dd>{formatDay(transfer.transferred_on)}</dd></div>
          <div><dt>Người lập</dt><dd>{transfer.created_by_name ?? "—"}<br /><small>{formatTime(transfer.created_at)}</small></dd></div>
          {transfer.can_see_cost && <div><dt>Giá trị chuyển</dt><dd><Money value={Number(transfer.value ?? 0)} /></dd></div>}
        </dl>
        {transfer.note && <p className="fi-note st-gap-top">{transfer.note}</p>}
      </section>
      <section className="fi-card" aria-label="Nguyên liệu chuyển">
        <div className="fi-table-wrap"><table className="fi-table">
          <thead><tr><th>Nguyên liệu</th><th className="is-num">Số lượng</th><th className="is-num">Quy ra tồn kho</th><th>Hạn sử dụng</th>
            {transfer.can_see_cost && <><th className="is-num">Giá vốn / đơn vị tồn</th><th className="is-num">Thành tiền</th></>}</tr></thead>
          <tbody>{transfer.lines.map((line, index) => (
            <tr key={index}>
              <td><Link className="fi-link" href={`/dashboard/stock/ingredients/${line.ingredient_id}`}>{line.ingredient}</Link><small>{line.code}</small></td>
              <td className="is-num">{formatQuantity(line.quantity)} {line.unit_label}</td>
              <td className="is-num">{formatQuantity(line.base_quantity)} {line.base_unit}</td>
              <td>{line.expiry_date ? formatDay(line.expiry_date) : <small>—</small>}</td>
              {transfer.can_see_cost && <>
                <td className="is-num">{Number(line.unit_cost ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} đ/{line.base_unit}</td>
                <td className="is-num"><Money value={Number(line.value ?? 0)} /></td>
              </>}
            </tr>
          ))}</tbody>
        </table></div>
        <p className="fi-note st-gap-top">Hạn sử dụng là hạn gần nhất của các lô đã lấy ở kho chuyển đi.</p>
      </section>
    </main>
  );
}
