import type { SupabaseClient } from "@supabase/supabase-js";
import { cashDifference, shiftDuration } from "@/lib/cash-shift";
import { formatPrice } from "../data";

/** A row of store_cash_shifts; the later columns are missing before their migration. */
export type Shift = {
  id: string; user_id: string | null; opened_at: string; opening_cash_vnd: number; closed_at: string | null;
  cash_collected_vnd: number | null; cash_orders: number | null; transfer_collected_vnd: number | null; transfer_orders: number | null;
  unrecorded_vnd: number | null; expected_cash_vnd: number | null; counted_cash_vnd: number | null; note: string;
  cash_spent_vnd?: number | null; spent_note?: string; kept_cash_vnd?: number | null;
  closed_by?: string | null; received_at?: string | null; received_by?: string | null;
};
const baseColumns = "id, user_id, opened_at, opening_cash_vnd, closed_at, cash_collected_vnd, cash_orders, transfer_collected_vnd, transfer_orders, unrecorded_vnd, expected_cash_vnd, counted_cash_vnd, note";
const handoverColumns = `${baseColumns}, cash_spent_vnd, spent_note, kept_cash_vnd`;
const receiptColumns = `${handoverColumns}, closed_by, received_at, received_by`;
/** Columns by migration: 202612060009 (receipt), 202612060007 (handover), 202612060006 (base). */
const columnSets = [["receipt", receiptColumns], ["handover", handoverColumns], ["base", baseColumns]] as const;
export type ShiftColumns = (typeof columnSets)[number][0];
const selectShifts = (supabase: SupabaseClient, columns: string) => supabase.from("store_cash_shifts").select(columns);
type ShiftQuery = ReturnType<typeof selectShifts>;

export const dateTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
export const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * Shifts of a store, with the newest columns the database has (a missing column, 42703, falls back to
 * the previous migration's). `filter` narrows the query (member, dates, open or closed).
 */
export async function readShifts(supabase: SupabaseClient, storeId: string, filter: (query: ShiftQuery) => ShiftQuery) {
  for (const [columns, list] of columnSets) {
    const result = await filter(selectShifts(supabase, list).eq("store_id", storeId));
    if (!result.error) return { data: (result.data ?? []) as unknown as Shift[], error: null, columns };
    if (result.error.code !== "42703") return { data: [] as Shift[], error: result.error, columns };
  }
  return { data: [] as Shift[], error: { code: "42703", message: "missing columns" }, columns: "base" as ShiftColumns };
}

/** Cash a closed shift hands to the owner: what was counted minus what was kept for the next shift. */
export const handedOver = (shift: Shift) => Number(shift.counted_cash_vnd ?? 0) - Number(shift.kept_cash_vnd ?? 0);

/** Closed by the owner on behalf of the member ("chốt hộ"). */
export const closedByOwner = (shift: Shift) => Boolean(shift.closed_by && shift.closed_by !== shift.user_id);

export function DifferenceTag({ expected, counted }: { expected: number; counted: number }) {
  const difference = cashDifference(expected, counted);
  return <span className="cs-diff" data-kind={difference.kind}>
    {difference.kind === "match" ? "Khớp" : `${difference.kind === "over" ? "Thừa" : "Thiếu"} ${formatPrice(difference.amount)}`}
  </span>;
}

/** "Đã nhận" / "Chờ nộp" of a closed shift; nothing before migration 202612060009. */
export function ReceiptTag({ shift }: { shift: Shift }) {
  if (shift.received_at === undefined) return null;
  return shift.received_at
    ? <span className="cs-receipt" data-received="">Chủ quán đã nhận {dateTime.format(new Date(shift.received_at))}</span>
    : <span className="cs-receipt">Chờ nộp</span>;
}

/** Closed shifts, newest first. `nameOf` adds the member column (owner views). */
export function ShiftTable({ shifts, nameOf }: { shifts: Shift[]; nameOf?: (id: string | null) => string }) {
  return <div className="cs-table-wrap"><table className="cs-table">
    <thead><tr>
      {nameOf && <th scope="col">Người</th>}
      <th scope="col">Ca</th><th scope="col" className="is-num">Đầu ca</th><th scope="col" className="is-num">Tiền mặt thu</th>
      <th scope="col" className="is-num">Chi</th><th scope="col" className="is-num">Cần có</th><th scope="col" className="is-num">Đếm được</th>
      <th scope="col">Chênh lệch</th><th scope="col" className="is-num">Nộp chủ quán</th>
    </tr></thead>
    <tbody>{shifts.map((shift) => <tr key={shift.id}>
      {nameOf && <td className="cs-person">{nameOf(shift.user_id)}</td>}
      <td><span className="cs-when">{dateTime.format(new Date(shift.opened_at))} → {clock.format(new Date(shift.closed_at!))}</span>
        <small>{shiftDuration(shift.opened_at, shift.closed_at!)}{closedByOwner(shift) ? " · chủ quán chốt hộ" : ""}{shift.note ? ` · ${shift.note}` : ""}</small></td>
      <td className="is-num">{formatPrice(Number(shift.opening_cash_vnd))}</td>
      <td className="is-num">{formatPrice(Number(shift.cash_collected_vnd))}<small>{shift.cash_orders} đơn</small></td>
      <td className="is-num">{shift.cash_spent_vnd ? <>{formatPrice(Number(shift.cash_spent_vnd))}<small title={shift.spent_note}>{shift.spent_note}</small></> : "—"}</td>
      <td className="is-num">{formatPrice(Number(shift.expected_cash_vnd))}</td>
      <td className="is-num"><b>{formatPrice(Number(shift.counted_cash_vnd))}</b></td>
      <td><DifferenceTag expected={Number(shift.expected_cash_vnd)} counted={Number(shift.counted_cash_vnd)} /></td>
      <td className="is-num">{formatPrice(handedOver(shift))}<small><ReceiptTag shift={shift} /></small></td>
    </tr>)}</tbody>
  </table></div>;
}
