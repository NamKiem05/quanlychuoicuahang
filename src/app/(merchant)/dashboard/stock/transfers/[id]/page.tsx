import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { formatQuantity, formatUnitCost } from "@/lib/inventory";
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

  const showExpiry = transfer.lines.some((line) => line.expiry_date);
  const total = Number(transfer.value ?? transfer.lines.reduce((sum, line) => sum + Number(line.value ?? 0), 0));
  return (
    <main className="admin-content fi-page">
      <StockHeader title={`Phiếu điều chuyển ${transfer.code}`} active="/dashboard/stock/transfers" back={back}
        actions={<Link className="fi-button is-ghost" href="/dashboard/stock/transfers?add=1">+ Phiếu điều chuyển mới</Link>}
        description="Phiếu đã ghi không sửa được. Chuyển nhầm thì lập phiếu điều chuyển ngược lại." />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin phiếu">
        <div className="st-route" aria-label={`Chuyển từ ${transfer.from ?? "—"} đến ${transfer.to ?? "—"}`}>
          <div><small>Chuyển từ kho</small><b>{transfer.from ?? "—"}</b></div>
          <span className="st-route-arrow" aria-hidden="true">→</span>
          <div><small>Đến kho</small><b>{transfer.to ?? "—"}</b></div>
        </div>
        <dl className="st-facts st-gap-top">
          <div><dt>Ngày điều chuyển</dt><dd>{formatDay(transfer.transferred_on)}</dd></div>
          <div><dt>Người lập</dt><dd>{transfer.created_by_name ?? "—"}<br /><small>{formatTime(transfer.created_at)}</small></dd></div>
          {transfer.note && <div className="st-fact-wide"><dt>Ghi chú</dt><dd className="st-fact-text">{transfer.note}</dd></div>}
        </dl>
      </section>
      <section className="fi-card" aria-labelledby="st-transfer-lines">
        <h2 className="fi-card-title" id="st-transfer-lines">Nguyên liệu chuyển <small>{transfer.lines.length} dòng</small></h2>
        <div className="fi-table-wrap"><table className="fi-table st-receipt-lines">
          <thead><tr><th>Nguyên liệu</th><th className="is-num">Số lượng</th>{showExpiry && <th>Hạn sử dụng</th>}
            {transfer.can_see_cost && <><th className="is-num">Giá bình quân</th><th className="is-num">Thành tiền</th></>}</tr></thead>
          <tbody>{transfer.lines.map((line, index) => {
            const converted = line.unit_label !== line.base_unit;
            return (
              <tr key={index}>
                <td><Link className="fi-link" href={`/dashboard/stock/ingredients/${line.ingredient_id}`}>{line.ingredient}</Link><small>{line.code}</small></td>
                <td className="is-num"><b>{formatQuantity(line.quantity)} {line.unit_label}</b>{converted && <small>= {formatQuantity(line.base_quantity)} {line.base_unit}</small>}</td>
                {showExpiry && <td>{line.expiry_date ? formatDay(line.expiry_date) : <small>—</small>}</td>}
                {transfer.can_see_cost && <>
                  <td className="is-num">{line.unit_cost === null ? "—" : formatUnitCost(Number(line.unit_cost), line.base_unit)}</td>
                  <td className="is-num"><b><Money value={Number(line.value ?? 0)} /></b></td>
                </>}
              </tr>
            );
          })}</tbody>
        </table></div>
        {transfer.can_see_cost && (
          <div className="st-receipt-foot">
            <dl className="st-totals"><div className="is-total"><dt>Tổng giá trị chuyển</dt><dd><Money value={total} /></dd></div></dl>
          </div>
        )}
        <p className="fi-note st-gap-top">{transfer.can_see_cost ? "Chuyển theo giá bình quân của kho chuyển đi, nên tổng giá trị tồn kho của quán không đổi. " : ""}{showExpiry ? "Hạn sử dụng là hạn gần nhất của các lô đã lấy ở kho chuyển đi." : ""}</p>
      </section>
    </main>
  );
}
