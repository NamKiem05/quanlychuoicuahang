"use client";

import { useActionState, useId, useRef, useState } from "react";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { createPromotionInDialog, type PromotionFormState } from "../actions";

type DiscountType = "percent" | "fixed";

/**
 * "Tạo mã giảm giá" button and its dialog (native <dialog>). An error stays in the open dialog with
 * what was typed; once saved, the dialog closes and clears its form, and the refreshed list shows the code.
 */
export default function CreatePromotionDialog({ today, triggerLabel = "Tạo mã giảm giá" }: { today: string; triggerLabel?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const [type, setType] = useState<DiscountType>("percent");
  const [state, action, pending] = useActionState<PromotionFormState, FormData>(async (previous, data) => {
    const result = await createPromotionInDialog(previous, data);
    // Saved: the refreshed page comes with this answer, so the new code is listed as the dialog closes.
    if (result.created !== previous.created) {
      form.current?.reset();
      setType("percent");
      dialog.current?.close();
    }
    return result;
  }, { error: null, created: 0 });
  // The error is hidden again when the dialog is reopened.
  const [errorShown, setErrorShown] = useState(true);

  const error = errorShown ? state.error : null;
  return <>
    <button type="button" className="ui-btn ui-btn-primary" onClick={() => { setErrorShown(false); dialog.current?.showModal(); }}>
      <SidebarIcon name="plus" />{triggerLabel}
    </button>
    <dialog ref={dialog} className="ui-dialog promo-dialog" aria-labelledby={titleId} onMouseDown={closeOnBackdrop}>
      <DialogHead id={titleId} title="Tạo mã giảm giá" note="Khách nhập mã lúc thanh toán trên web hoặc app để được giảm giá." onClose={() => dialog.current?.close()} />
      <form ref={form} onSubmit={(event) => { setErrorShown(true); submitKeepingValues(action)(event); }}>
        <div className="ui-dialog-body promo-form">
          {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}

          <label className="ui-field">Mã giảm giá
            <input className="ui-input promo-code-input" name="code" required minLength={3} maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9\-]{2,23}" placeholder="VD: ANNGON20" autoComplete="off" aria-describedby={`${titleId}-code`} />
            <small className="ui-hint" id={`${titleId}-code`}>3–24 ký tự: chữ, số hoặc dấu gạch ngang. Mã tự viết hoa.</small>
          </label>

          <div className="ui-form-grid">
            <div className="ui-field">
              <span id={`${titleId}-type`}>Hình thức giảm</span>
              <div className="ui-segmented is-radio" role="radiogroup" aria-labelledby={`${titleId}-type`}>
                <label><input type="radio" name="discount_type" value="percent" checked={type === "percent"} onChange={() => setType("percent")} /><span>Theo %</span></label>
                <label><input type="radio" name="discount_type" value="fixed" checked={type === "fixed"} onChange={() => setType("fixed")} /><span>Số tiền</span></label>
              </div>
            </div>
            <label className="ui-field">Mức giảm
              <span className="ui-group">
                <input key={type} name="discount_value" type="number" inputMode="numeric" min="1" max={type === "percent" ? 100 : 1_000_000_000} step="1" required placeholder={type === "percent" ? "VD: 20" : "VD: 30000"} />
                <span>{type === "percent" ? "%" : "₫"}</span>
              </span>
            </label>
            <label className="ui-field">Đơn tối thiểu
              <span className="ui-group"><input name="minimum_subtotal_vnd" type="number" inputMode="numeric" min="0" max="1000000000000" step="1000" defaultValue="0" required /><span>₫</span></span>
            </label>
            <label className="ui-field">Giới hạn lượt dùng
              <span className="ui-group"><input name="usage_limit" type="number" inputMode="numeric" min="1" max="1000000" step="1" placeholder="Không giới hạn" /><span>lượt</span></span>
            </label>
            <label className="ui-field">Bắt đầu từ<input name="starts_on" type="date" className="ui-input" min={today} aria-describedby={`${titleId}-start`} />
              <small className="ui-hint" id={`${titleId}-start`}>Để trống: từ hôm nay.</small>
            </label>
            <label className="ui-field">Ngày hết hạn<input name="ends_on" type="date" className="ui-input" min={today} aria-describedby={`${titleId}-end`} />
              <small className="ui-hint" id={`${titleId}-end`}>Để trống: không hết hạn.</small>
            </label>
          </div>

          <label className="ui-switch">
            <input name="is_public" type="checkbox" />
            <i aria-hidden="true" />
            <span>Hiện trên app khách hàng<small>Khách thấy mã ở mục Ưu đãi trên app. Tắt nếu chỉ muốn gửi mã cho khách quen.</small></span>
          </label>
          <p className="ui-note">{type === "percent" ? "Giảm theo % tối đa 100%, " : "Số tiền giảm "}chỉ tính trên tiền món, không trừ phí giao hàng.</p>
        </div>
        <div className="ui-dialog-actions">
          <button type="button" className="ui-btn" onClick={() => dialog.current?.close()}>Hủy</button>
          <button className="ui-btn ui-btn-primary" type="submit" disabled={pending}>{pending ? "Đang tạo…" : "Tạo mã"}</button>
        </div>
      </form>
    </dialog>
    {state.created > 0 && <Toast key={state.created} message="Đã tạo mã giảm giá." variant="success" />}
  </>;
}

