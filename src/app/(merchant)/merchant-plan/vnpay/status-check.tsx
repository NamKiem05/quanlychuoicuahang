"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { checkVnpayPlanPayment, type VnpayCheckResult } from "../actions";

/**
 * Asks VNPay about the payment as soon as the page opens (and again on demand), so the plan is
 * activated even when VNPay's IPN cannot reach this server. Retries a few times while VNPay is still
 * processing. The page reloads once the payment is confirmed.
 */
export default function VnpayStatusCheck({ txnRef }: { txnRef: string }) {
  const router = useRouter();
  const [result, setResult] = useState<VnpayCheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const attempts = useRef(0);

  const check = useCallback(async () => {
    setBusy(true);
    attempts.current += 1;
    const next = await checkVnpayPlanPayment(txnRef).catch((): VnpayCheckResult => ({ state: "error", message: "Chưa kiểm tra được. Vui lòng thử lại." }));
    setBusy(false);
    setResult(next);
    if (next.state === "approved") router.refresh();
    return next;
  }, [router, txnRef]);

  useEffect(() => {
    let timer = 0;
    const run = async () => {
      const next = await check();
      if (next.state === "waiting" && attempts.current < 3) timer = window.setTimeout(() => void run(), 8000);
    };
    void run();
    return () => window.clearTimeout(timer);
  }, [check]);

  return (
    <div className="merchant-plan-vnpay-check" aria-live="polite">
      <p>{busy ? "Đang kiểm tra với VNPay…" : result?.message ?? "Đang kiểm tra với VNPay…"}</p>
      {!busy && result && result.state !== "approved" && (
        <button type="button" className="secondary-submit" onClick={() => void check()}>Kiểm tra với VNPay</button>
      )}
    </div>
  );
}
