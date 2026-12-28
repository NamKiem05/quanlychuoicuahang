"use client";

import { useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { MAX_ORDER_WINDOWS, dayWindows, formatOrderHour, validateDayWindows, type OrderHours, type OrderWindow } from "@/lib/store-order-hours";

type TimeWindow = { opens: string; closes: string };
type DayState = { open: boolean; windows: TimeWindow[] };

/** Monday first, as shops read their week; values are JS weekdays (0 = Sunday). */
const days = [["Thứ hai", 1], ["Thứ ba", 2], ["Thứ tư", 3], ["Thứ năm", 4], ["Thứ sáu", 5], ["Thứ bảy", 6], ["Chủ nhật", 0]] as const;
const DEFAULT_WINDOW: TimeWindow = { opens: "08:00", closes: "21:00" };
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function initialDays(hours: OrderHours | null): DayState[] {
  return Array.from({ length: 7 }, (_, day) => {
    const windows = dayWindows(hours?.[day]);
    return {
      // No schedule yet: every day starts open with the default window.
      open: !hours || windows.length > 0,
      windows: windows.length
        ? windows.map(([opens, closes]) => ({ opens: formatOrderHour(opens), closes: formatOrderHour(closes) }))
        : [{ ...DEFAULT_WINDOW }],
    };
  });
}

/**
 * Weekly order schedule with up to three windows per day (e.g. lunch and dinner).
 * Posts schedule_enabled, day_<d> and opens_<d>_<n> / closes_<d>_<n>; the server re-validates.
 */
export default function OrderHoursEditor({ hours }: { hours: OrderHours | null }) {
  const [enabled, setEnabled] = useState(hours !== null);
  const [state, setState] = useState(() => initialDays(hours));

  const update = (day: number, change: (current: DayState) => DayState) =>
    setState((current) => current.map((entry, index) => index === day ? change(entry) : entry));
  const setWindow = (day: number, index: number, patch: Partial<TimeWindow>) =>
    update(day, (entry) => ({ ...entry, windows: entry.windows.map((window, i) => i === index ? { ...window, ...patch } : window) }));
  const copyToAll = (day: number) => {
    const source = state[day];
    setState(state.map(() => ({ open: source.open, windows: source.windows.map((window) => ({ ...window })) })));
  };

  return (
    <div className="order-hours-editor">
      <label className="ui-switch">
        <input type="checkbox" name="schedule_enabled" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <i aria-hidden="true" />
        <span>Áp dụng lịch nhận đơn<small>{enabled
          ? "Ngoài các khung giờ này, khách xem được thực đơn nhưng không đặt được món. Quán nghỉ trưa thì thêm khung giờ thứ hai."
          : "Đang tắt: quán nhận đơn cả ngày (vẫn có thể tạm ngưng bằng công tắc Nhận đơn online ở trang Tổng quan)."}</small></span>
      </label>
      {/* Shown only while the schedule is on; the entered days stay in state if it is switched off and on again. */}
      {enabled && <fieldset className="order-hours-week">
        <legend className="sr-only">Lịch nhận đơn trong tuần</legend>
        {days.map(([label, day]) => {
          const entry = state[day];
          const problem = entry.open ? validateDayWindows(entry.windows.map((window): OrderWindow => [toMinutes(window.opens), toMinutes(window.closes)])) : null;
          return (
            <div className={`order-hours-day${entry.open ? "" : " is-closed"}`} key={day}>
              <label className="order-hours-day-toggle">
                <input type="checkbox" name={`day_${day}`} checked={entry.open} onChange={(event) => update(day, (current) => ({ ...current, open: event.target.checked }))} />
                <b>{label}</b>
              </label>
              {entry.open ? (
                <div className="order-hours-windows">
                  {entry.windows.map((window, index) => (
                    <div className="order-hours-window" key={index}>
                      <input type="time" required className="ui-input" aria-label={`${label}, khung ${index + 1}, mở lúc`} name={`opens_${day}_${index}`} value={window.opens} onChange={(event) => setWindow(day, index, { opens: event.target.value })} />
                      <span aria-hidden="true">–</span>
                      <input type="time" required className="ui-input" aria-label={`${label}, khung ${index + 1}, đóng lúc`} name={`closes_${day}_${index}`} value={window.closes} onChange={(event) => setWindow(day, index, { closes: event.target.value })} />
                      {toMinutes(window.closes) < toMinutes(window.opens) && <span className="ui-badge">Qua đêm</span>}
                      {entry.windows.length > 1 && (
                        <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`Xóa khung ${index + 1} của ${label}`}
                          onClick={() => update(day, (current) => ({ ...current, windows: current.windows.filter((_, i) => i !== index) }))}><SidebarIcon name="close" /></button>
                      )}
                    </div>
                  ))}
                  <div className="order-hours-actions">
                    {entry.windows.length < MAX_ORDER_WINDOWS && (
                      <button type="button" className="ui-link" onClick={() => update(day, (current) => ({ ...current, windows: [...current.windows, { opens: "17:00", closes: "21:00" }] }))}>Thêm khung giờ</button>
                    )}
                    <button type="button" className="ui-link" onClick={() => copyToAll(day)}>Áp dụng cho tất cả các ngày</button>
                  </div>
                  {problem && <p className="ui-error" role="alert">{problem}</p>}
                </div>
              ) : <span className="order-hours-closed">Nghỉ, không nhận đơn</span>}
            </div>
          );
        })}
      </fieldset>}
    </div>
  );
}
