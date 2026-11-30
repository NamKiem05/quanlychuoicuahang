"use client";

import { useEffect } from "react";

/** Print button for the kitchen ticket; opens the print dialog on load when autoPrint is set. */
export default function KitchenPrint({ autoPrint }: { autoPrint: boolean }) {
  useEffect(() => {
    if (!autoPrint) return;
    // Wait a frame so fonts and layout are ready before the dialog snapshots the page.
    const frame = window.requestAnimationFrame(() => window.print());
    return () => window.cancelAnimationFrame(frame);
  }, [autoPrint]);
  return (
    <div className="kitchen-ticket-actions">
      <button type="button" onClick={() => window.print()}>In phiếu bếp</button>
      <span>Chọn khổ giấy 80mm và lề “Không” trong hộp thoại in.</span>
    </div>
  );
}
