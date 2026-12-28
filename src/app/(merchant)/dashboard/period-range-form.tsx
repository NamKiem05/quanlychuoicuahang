"use client";

import Form from "next/form";
import { useFormStatus } from "react-dom";

/**
 * From–to dates of the dashboard period, in the page header next to "Xem website". A GET form with
 * client-side navigation (next/form): the page reads period=custom&from&to (readPeriod, at most 366
 * days, an end after today becomes today). While the next page loads, the button shows a bar and the
 * figures dim (overview-page.css).
 */
export default function PeriodRangeForm({ from, to, today }: { from: string; to: string; today: string }) {
  return (
    <Form key={`${from}:${to}`} action="/dashboard" scroll={false} className="mo-range" aria-label="Khoảng thời gian của số liệu">
      <input type="hidden" name="period" value="custom" />
      <label><span>Từ ngày</span><input type="date" name="from" defaultValue={from} max={today} required /></label>
      <label><span>Đến ngày</span><input type="date" name="to" defaultValue={to} max={today} required /></label>
      <SubmitButton />
    </Form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="ui-btn ui-btn-primary mo-range-submit" data-pending={pending || undefined} aria-busy={pending || undefined}>
      Xem<span className="ui-link-pending" data-pending={pending || undefined} aria-hidden="true" />
    </button>
  );
}
