import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import LinkPending from "@/components/ui/link-pending";
import Pager from "@/components/ui/pager";
import Toast from "@/components/ui/toast";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { careOutcomes, careSignals, dayLabel, isCareSignal, signalDetail, vietnamToday, type CareStore } from "@/lib/store-care";
import { createClient } from "@/lib/supabase/server";
import CareNoteButton, { careMessages } from "./care-note";
import "../admin-list.css";
import "./store-health.css";

export const metadata: Metadata = { title: "Sức khỏe cửa hàng | Quản trị" };
export const instant = false;

const path = "/admin/store-health";
const pageSize = 20;
type Search = { view?: string; reason?: string; q?: string; page?: string; message?: string };

export default async function StoreHealthPage({ searchParams }: { searchParams: Promise<Search> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "stores.view");
  const granted = await myPlatformPermissions(supabase);
  const canNote = hasPermission(granted, "stores.manage") || hasPermission(granted, "support.manage");

  const view = query.view === "scheduled" ? "scheduled" : "todo";
  const reason = isCareSignal(query.reason) || (query.reason === "due" && view === "todo") ? query.reason : "";
  const search = String(query.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const message = query.message && Object.hasOwn(careMessages, query.message) ? careMessages[query.message] : undefined;
  const href = (changes: Record<string, string | number>) => {
    const params = new URLSearchParams(Object.entries({ view: view === "scheduled" ? view : "", reason, q: search, ...changes })
      .filter(([key, value]) => value !== "" && !(key === "page" && Number(value) === 1)).map(([key, value]) => [key, String(value)]));
    return path + (params.size ? `?${params}` : "");
  };

  const { data, error } = await supabase.rpc("platform_store_health", { p_view: view, p_reason: reason || null, p_search: search, p_limit: pageSize, p_offset: (page - 1) * pageSize });
  const list = error ? null : data as { total: number; counts: { todo: number; scheduled: number }; rows: CareStore[] };
  const now = new Date();
  const today = vietnamToday(now);
  const filtered = Boolean(reason || search);

  return (
    <div className="admin-content ui-page">
      <header className="ui-page-head"><div>
        <h1>Sức khỏe cửa hàng</h1>
        <p className="ui-page-meta">Các quán đang mở nhưng có dấu hiệu gặp khó hoặc sắp rời đi. Không tính đơn hủy và đơn bị từ chối.</p>
      </div></header>
      <Toast message={message?.text} variant={message?.variant} />
      <section className="ui-card" aria-label="Danh sách cửa hàng cần chăm sóc">
        <nav className="ui-segmented" aria-label="Việc chăm sóc">
          <Link href={href({ view: "" })} aria-current={view === "todo" ? "page" : undefined}>Cần chăm sóc {list && <span className="ui-count">{list.counts.todo.toLocaleString("vi-VN")}</span>}<LinkPending /></Link>
          <Link href={href({ view: "scheduled", reason: reason === "due" ? "" : reason })} aria-current={view === "scheduled" ? "page" : undefined}>Đã liên hệ, chờ xem lại {list && <span className="ui-count">{list.counts.scheduled.toLocaleString("vi-VN")}</span>}<LinkPending /></Link>
        </nav>
        <form className="al-tools" action={path} role="search">
          {view === "scheduled" && <input type="hidden" name="view" value={view} />}
          <label className="ui-field al-search">Tìm cửa hàng<input className="ui-input" type="search" name="q" maxLength={100} defaultValue={search} placeholder="Tên, đường dẫn hoặc số điện thoại" /></label>
          <label className="ui-field">Dấu hiệu<select className="ui-select" name="reason" defaultValue={reason} key={`${view}-${reason}`}>
            <option value="">Tất cả</option>
            {view === "todo" && <option value="due">Đến hẹn gọi lại</option>}
            {Object.entries(careSignals).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button className="ui-btn" type="submit">Lọc</button>
          {filtered && <Link className="ui-link" href={href({ reason: "", q: "" })}>Xóa bộ lọc</Link>}
        </form>

        {!list ? <p className="ui-alert ui-alert-danger" role="alert">{error?.code === "PGRST202" ? "Cần chạy migration 202701010007_store_care.sql trước khi dùng trang này." : "Chưa tải được danh sách. Vui lòng tải lại trang."}</p>
          : !list.rows.length ? <div className="ui-empty">
            <b>{filtered ? "Không có cửa hàng khớp bộ lọc" : view === "todo" ? "Không có cửa hàng nào cần chăm sóc" : "Chưa có cửa hàng nào đang chờ xem lại"}</b>
            <p>{filtered ? "Thử từ khóa hoặc dấu hiệu khác." : view === "todo" ? "Khi một quán ngừng có đơn, đơn giảm mạnh hoặc gói sắp hết, quán sẽ hiện ở đây." : "Ghi chú xong một quán, quán sẽ chuyển sang đây tới ngày xem lại."}</p>
          </div>
          : <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Cửa hàng</th><th scope="col">Dấu hiệu</th><th scope="col">Đơn gần nhất</th><th scope="col">Ghi chú gần nhất</th>{view === "scheduled" && <th scope="col">Xem lại</th>}{canNote && <th scope="col"><span className="sr-only">Thao tác</span></th>}</tr></thead>
            <tbody>{list.rows.map((store) => <tr key={store.id}>
              <td><div className="al-who">
                <span className="al-logo" aria-hidden="true">{store.logo_url ? <Image src={store.logo_url} width={36} height={36} alt="" unoptimized /> : store.name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}</span>
                <div><Link href={`/admin/stores/${store.id}`}>{store.name}</Link><small>{store.phone ? <a href={`tel:${store.phone.replace(/[^\d+]/g, "")}`}>{store.phone}</a> : "Chưa có số điện thoại"}</small></div>
              </div></td>
              <td><ul className="sh-signals">
                {store.due && <li><span className="ui-badge ui-badge-info">Đến hẹn gọi lại</span><small>Hẹn ngày {dayLabel(store.note!.next_contact_on!)}</small></li>}
                {store.signals.map((signal) => <li key={signal}>
                  <span className={`ui-badge ${signal === "plan" || signal === "no_orders" ? "ui-badge-danger" : "ui-badge-warning"}`}>{careSignals[signal]}</span>
                  <small>{signalDetail(signal, store, now)}</small>
                </li>)}
                {!store.due && !store.signals.length && <li><small>Không còn dấu hiệu nào</small></li>}
              </ul></td>
              <td className="al-nowrap">{store.last_order_at ? dayLabel(store.last_order_at) : <span className="al-muted">Chưa có đơn</span>}</td>
              <td className="sh-note">{store.note ? <><b>{careOutcomes[store.note.outcome]}</b><small className="sh-text" title={store.note.note}>{store.note.note}</small><small>{store.note.author || "Quản trị viên"}, {dayLabel(store.note.created_at)}</small></> : <span className="al-muted">Chưa liên hệ</span>}</td>
              {view === "scheduled" && <td className="al-nowrap">{dayLabel(store.returns_on!)}<small>{store.note?.next_contact_on ? "Đã hẹn" : "Không hẹn ngày"}</small></td>}
              {canNote && <td className="al-end"><CareNoteButton store={store} back={href({ page })} today={today} /></td>}
            </tr>)}</tbody>
          </table></div>}
        {list && <Pager page={page} pages={Math.max(1, Math.ceil(list.total / pageSize))} total={list.total} unit="cửa hàng" href={(target) => href({ page: target })} />}
      </section>
    </div>
  );
}
