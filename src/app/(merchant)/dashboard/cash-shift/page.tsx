import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import Toast from "@/components/ui/toast";
import { cashDifference, shiftDuration } from "@/lib/cash-shift";
import { isStaffRole, staffRoleLabels } from "@/lib/store-permissions";
import { formatPrice, requireDashboardPage } from "../data";
import CloseShiftForm from "./close-shift-form";
import OpenShiftForm from "./open-shift-form";
import "./cash-shift.css";

export const metadata: Metadata = { title: "Đối soát ca | GrowDesk" };

const messages: Record<string, { text: string; variant: "success" | "error" | "warning" }> = {
  "cash-shift-opened": { text: "Đã mở ca. Tiền bạn thu từ bây giờ được tính vào ca này.", variant: "success" },
  "cash-shift-closed": { text: "Đã chốt ca và lưu kết quả đối soát.", variant: "success" },
  "cash-shift-amount-invalid": { text: "Số tiền chưa hợp lệ. Kiểm tra lại số đếm, tiền chi và tiền giữ lại.", variant: "error" },
  "cash-shift-spent-reason": { text: "Có chi tiền trong ca thì cần ghi lý do chi.", variant: "error" },
  "cash-shift-spent-too-much": { text: "Tiền chi lớn hơn tiền mặt của ca.", variant: "error" },
  "cash-shift-already-open": { text: "Bạn đang có một ca chưa chốt.", variant: "warning" },
  "cash-shift-already-closed": { text: "Ca này đã được chốt trước đó.", variant: "warning" },
  "cash-shift-not-allowed": { text: "Tài khoản của bạn không thu tiền nên không mở ca được.", variant: "error" },
  "cash-shift-migration": { text: "Cần chạy migration 202612060006_store_cash_shifts.sql trước khi dùng đối soát ca.", variant: "error" },
  "cash-shift-migration-handover": { text: "Cần chạy migration 202612060007_cash_shift_spending_handover.sql trước khi chốt ca.", variant: "error" },
  "cash-shift-failed": { text: "Chưa thực hiện được. Hãy thử lại.", variant: "error" },
};
const dateTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const today = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

type Shift = {
  id: string; user_id: string | null; opened_at: string; opening_cash_vnd: number; closed_at: string | null;
  cash_collected_vnd: number | null; cash_orders: number | null; transfer_collected_vnd: number | null; transfer_orders: number | null;
  unrecorded_vnd: number | null; expected_cash_vnd: number | null; counted_cash_vnd: number | null; note: string;
  cash_spent_vnd?: number | null; spent_note?: string; kept_cash_vnd?: number | null;
};
type Summary = { cash_vnd: number; cash_orders: number; transfer_vnd: number; transfer_orders: number; unrecorded_vnd: number; expected_cash_vnd: number };
const baseColumns = "id, user_id, opened_at, opening_cash_vnd, closed_at, cash_collected_vnd, cash_orders, transfer_collected_vnd, transfer_orders, unrecorded_vnd, expected_cash_vnd, counted_cash_vnd, note";
const handoverColumns = `${baseColumns}, cash_spent_vnd, spent_note, kept_cash_vnd`;

/** Shifts with the spending and handover columns (202612060007), or without them before that migration. */
async function readShifts(supabase: SupabaseClient, storeId: string, userId: string | null, limit: number) {
  const build = (columns: string) => {
    const query = supabase.from("store_cash_shifts").select(columns).eq("store_id", storeId);
    return (userId ? query.eq("user_id", userId) : query).order("opened_at", { ascending: false }).limit(limit);
  };
  const full = await build(handoverColumns);
  if (!full.error || full.error.code !== "42703") return { data: (full.data ?? []) as unknown as Shift[], error: full.error, handover: !full.error };
  const base = await build(baseColumns);
  return { data: (base.data ?? []) as unknown as Shift[], error: base.error, handover: false };
}

/*
 * Cash shifts: whoever takes money opens a shift with the float, and closes it by counting the drawer
 * note by note; the database computes what the drawer should hold. The owner also sees every shift.
 */
export default async function CashShiftPage({ searchParams }: { searchParams: Promise<{ message?: string; shift?: string }> }) {
  const [{ supabase, store, membership, userId, email }, query] = await Promise.all([requireDashboardPage("/dashboard/cash-shift"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const owner = membership.role === "owner";
  const notice = messages[query.message ?? ""];
  const now = new Date();

  const [ownResult, storeResult, staffList, roleResult, profile, lastKept] = await Promise.all([
    readShifts(supabase, store.id, userId, 11),
    owner ? readShifts(supabase, store.id, null, 60) : null,
    owner ? supabase.rpc("owner_store_staff_list", { target_store: store.id }).range(0, 999) : null,
    supabase.from("store_members").select("user_id, staff_role").eq("store_id", store.id).eq("role", "staff"),
    supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
    supabase.rpc("store_last_kept_cash", { p_store: store.id }).maybeSingle(),
  ]);

  const roleOf = new Map((roleResult.error ? [] : roleResult.data ?? []).map((row) => [row.user_id as string, row.staff_role as unknown]));
  const roleLabel = (id: string, memberRole: string) => {
    if (memberRole === "owner") return "Chủ quán";
    const staffRole = roleOf.get(id);
    return isStaffRole(staffRole) ? staffRoleLabels[staffRole] : "Nhân viên";
  };
  const myName = (profile.data?.display_name as string | undefined)?.trim() || email || "Bạn";
  const myRole = roleLabel(userId, membership.role);

  const head = (open: boolean) => (
    <header className="cs-head">
      <div>
        <h1>{open ? "Kết ca & đếm tiền" : "Mở ca & đếm tiền"}</h1>
        <p>{open ? "Đếm từng loại tiền trong két, đối chiếu với hệ thống rồi chốt ca." : "Đếm tiền lẻ trong két (hoặc tiền cầm theo khi đi giao) rồi mở ca."}</p>
      </div>
      <time className="cs-now" dateTime={now.toISOString()}>{clock.format(now)} {today.format(now).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"))}</time>
    </header>
  );
  if (ownResult.error) {
    return <main className="admin-content cs-page">{head(false)}<p className="admin-error" role="alert">{ownResult.error.code === "42P01" || ownResult.error.code === "PGRST205"
      ? "Cần chạy migration 202612060006_store_cash_shifts.sql trước khi dùng đối soát ca."
      : "Chưa tải được ca làm việc. Vui lòng tải lại trang."}</p></main>;
  }

  const own = ownResult.data;
  const open = own.find((shift) => !shift.closed_at) ?? null;
  const summaryResult = open ? await supabase.rpc("store_cash_shift_summary", { p_shift: open.id }) : null;
  const summary = (summaryResult && !summaryResult.error ? summaryResult.data : null) as Summary | null;
  const recentOwn = own.filter((shift) => shift.closed_at).slice(0, 10);
  const justClosed = query.message === "cash-shift-closed" ? own.find((shift) => shift.id === query.shift && shift.closed_at) ?? null : null;
  const previousKept = !lastKept.error && lastKept.data ? Number((lastKept.data as { kept_cash_vnd: number }).kept_cash_vnd) : null;
  const handover = ownResult.handover;

  const info = (
    <section className="cs-panel cs-info" aria-label="Thông tin ca">
      <div><span>Nhân viên</span><b>{myName}</b><small>{myRole}</small></div>
      {open ? <>
        <div><span>Mở ca lúc</span><b>{clock.format(new Date(open.opened_at))}</b><small>{dateTime.format(new Date(open.opened_at)).split(" ").slice(1).join(" ")}</small></div>
        <div><span>Thời gian ca</span><b>{shiftDuration(open.opened_at, now.toISOString())}</b><small><Link href="/dashboard/cash-shift">Cập nhật số liệu</Link></small></div>
      </> : <>
        <div><span>Ca trước để lại</span><b>{previousKept === null ? "—" : formatPrice(previousKept)}</b><small>{previousKept === null ? "chưa có bàn giao" : "theo lần chốt ca gần nhất"}</small></div>
        <div><span>Cửa hàng</span><b>{store.name}</b><small>{clock.format(now)}</small></div>
      </>}
    </section>
  );

  // Owner: every shift with the member's name.
  const people = new Map(((staffList && !staffList.error ? staffList.data : null) as { user_id: string; role: string; email: string | null; display_name: string | null }[] | null ?? [])
    .map((row) => [row.user_id, row.display_name?.trim() || row.email || "Thành viên"]));
  const allShifts = storeResult && !storeResult.error ? storeResult.data : [];
  const othersOpen = allShifts.filter((shift) => !shift.closed_at && shift.user_id !== userId);
  const closedShifts = allShifts.filter((shift) => shift.closed_at);
  const shortTotal = closedShifts.reduce((sum, shift) => {
    const difference = cashDifference(Number(shift.expected_cash_vnd), Number(shift.counted_cash_vnd));
    return difference.kind === "short" ? sum + difference.amount : sum;
  }, 0);

  return (
    <main className="admin-content cs-page">
      {head(Boolean(open))}
      <Toast message={notice?.text} variant={notice?.variant ?? "success"} />
      {justClosed && <ResultCard shift={justClosed} />}
      {open && !handover && <p className="cs-warning">Chưa chạy migration <code>202612060007_cash_shift_spending_handover.sql</code>: cần chạy trước khi chốt ca.</p>}

      {open
        ? summary
          ? <>
              {Number(summary.unrecorded_vnd) > 0 && <p className="cs-warning">Có {formatPrice(Number(summary.unrecorded_vnd))} tiền bàn chưa ghi cách trả (tiền mặt hay chuyển khoản), nên không được tính vào két.</p>}
              <CloseShiftForm shiftId={open.id} opening={Number(open.opening_cash_vnd)} collected={Number(summary.cash_vnd)} collectedOrders={Number(summary.cash_orders)} info={info} />
            </>
          : <p className="admin-error" role="alert">Chưa tính được tiền của ca. Vui lòng tải lại trang.</p>
        : <OpenShiftForm previousKept={previousKept} info={info} />}

      {owner && <section className="cs-card" aria-labelledby="cs-store-title">
        <header className="cs-card-head">
          <div>
            <h2 id="cs-store-title">Ca của cả quán</h2>
            <p>60 ca gần nhất · chỉ chủ quán thấy phần này.{shortTotal > 0 && <> Tổng tiền thiếu: <b className="cs-short">{formatPrice(shortTotal)}</b>.</>}</p>
          </div>
        </header>
        {othersOpen.length > 0 && <ul className="cs-open-list">{othersOpen.map((shift) => {
          const name = shift.user_id ? people.get(shift.user_id) : null;
          return <li key={shift.id}><span className="cs-live"><span aria-hidden="true" /> Đang mở</span><b>{name ?? "Người đã rời quán"}</b><small>từ {dateTime.format(new Date(shift.opened_at))} · đầu ca {formatPrice(Number(shift.opening_cash_vnd))}</small></li>;
        })}</ul>}
        {closedShifts.length ? <ShiftTable shifts={closedShifts} nameOf={(id) => (id && people.get(id)) || "Người đã rời quán"} /> : <p className="cs-empty">Chưa có ca nào được chốt.</p>}
      </section>}

      {!owner && <section className="cs-card" aria-labelledby="cs-mine-title">
        <header className="cs-card-head"><div><h2 id="cs-mine-title">Các ca gần đây của bạn</h2><p>10 ca đã chốt gần nhất.</p></div></header>
        {recentOwn.length ? <ShiftTable shifts={recentOwn} /> : <p className="cs-empty">Bạn chưa chốt ca nào.</p>}
      </section>}
    </main>
  );
}

function DifferenceTag({ expected, counted }: { expected: number; counted: number }) {
  const difference = cashDifference(expected, counted);
  return <span className="cs-diff" data-kind={difference.kind}>
    {difference.kind === "match" ? "Khớp" : `${difference.kind === "over" ? "Thừa" : "Thiếu"} ${formatPrice(difference.amount)}`}
  </span>;
}

function ResultCard({ shift }: { shift: Shift }) {
  const kept = shift.kept_cash_vnd ?? null;
  return <section className="cs-card cs-result" aria-label="Kết quả ca vừa chốt">
    <h2>Kết quả ca vừa chốt</h2>
    <dl className="cs-figures">
      <div><dt>Cần có trong két</dt><dd>{formatPrice(Number(shift.expected_cash_vnd))}</dd></div>
      <div><dt>Đếm được</dt><dd>{formatPrice(Number(shift.counted_cash_vnd))}</dd></div>
      <div className="is-expected"><dt>Chênh lệch</dt><dd><DifferenceTag expected={Number(shift.expected_cash_vnd)} counted={Number(shift.counted_cash_vnd)} /></dd></div>
      {kept !== null && <div><dt>Giữ lại · nộp quỹ</dt><dd>{formatPrice(Number(kept))}</dd><small>nộp {formatPrice(Number(shift.counted_cash_vnd) - Number(kept))}</small></div>}
    </dl>
  </section>;
}

function ShiftTable({ shifts, nameOf }: { shifts: Shift[]; nameOf?: (id: string | null) => string }) {
  return <div className="cs-table-wrap"><table className="cs-table">
    <thead><tr>
      {nameOf && <th scope="col">Người</th>}
      <th scope="col">Ca</th><th scope="col" className="is-num">Đầu ca</th><th scope="col" className="is-num">Tiền mặt thu</th>
      <th scope="col" className="is-num">Chi</th><th scope="col" className="is-num">Cần có</th><th scope="col" className="is-num">Đếm được</th>
      <th scope="col">Chênh lệch</th><th scope="col" className="is-num">Giữ lại / nộp</th>
    </tr></thead>
    <tbody>{shifts.map((shift) => <tr key={shift.id}>
      {nameOf && <td className="cs-person">{nameOf(shift.user_id)}</td>}
      <td><span className="cs-when">{dateTime.format(new Date(shift.opened_at))} → {clock.format(new Date(shift.closed_at!))}</span><small>{shiftDuration(shift.opened_at, shift.closed_at!)}{shift.note ? ` · ${shift.note}` : ""}</small></td>
      <td className="is-num">{formatPrice(Number(shift.opening_cash_vnd))}</td>
      <td className="is-num">{formatPrice(Number(shift.cash_collected_vnd))}<small>{shift.cash_orders} đơn</small></td>
      <td className="is-num">{shift.cash_spent_vnd ? <>{formatPrice(Number(shift.cash_spent_vnd))}<small title={shift.spent_note}>{shift.spent_note}</small></> : "—"}</td>
      <td className="is-num">{formatPrice(Number(shift.expected_cash_vnd))}</td>
      <td className="is-num"><b>{formatPrice(Number(shift.counted_cash_vnd))}</b></td>
      <td><DifferenceTag expected={Number(shift.expected_cash_vnd)} counted={Number(shift.counted_cash_vnd)} /></td>
      <td className="is-num">{shift.kept_cash_vnd !== null && shift.kept_cash_vnd !== undefined ? <>{formatPrice(Number(shift.kept_cash_vnd))}<small>nộp {formatPrice(Number(shift.counted_cash_vnd) - Number(shift.kept_cash_vnd))}</small></> : "—"}</td>
    </tr>)}</tbody>
  </table></div>;
}
