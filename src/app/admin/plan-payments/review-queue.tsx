import { formatPlanAmount } from "@/lib/merchant-plans";
import FormDialog from "../form-dialog";
import { activatePlanPayment, resolvePlanMoney } from "./actions";

/** One open item of admin_plan_review_queue(). */
export type ReviewItem = {
  kind: "cancelled_paid" | "late_upgrade" | "sepay_unmatched" | "vnpay_unmatched";
  ref: string; payment_id: string | null; user_id: string | null; customer_name: string | null; store_name: string | null;
  transfer_code: string | null; plan: string | null; expected_vnd: number | null; received_vnd: number | null;
  provider: "sepay" | "vnpay" | "bank"; transaction_ref: string | null; occurred_at: string;
  can_activate: boolean; has_later_payment: boolean;
};
export type ReviewDecision = {
  id: string; action: "activated" | "refunded" | "dismissed"; refunded_amount_vnd: number | null; note: string;
  resolved_at: string; resolver: string; target: string;
};

const kinds: Record<ReviewItem["kind"], { title: string; hint: string }> = {
  cancelled_paid: { title: "Trả tiền vào mã đã hủy", hint: "Khách đã hủy yêu cầu nhưng vẫn thanh toán. Gói chưa được kích hoạt." },
  late_upgrade: { title: "Nâng cấp trả sau khi hết hạn báo giá", hint: "Tiền nâng cấp đến sau thời điểm hết hạn nên khách chưa được dùng gói cao hơn." },
  sepay_unmatched: { title: "Chuyển khoản SePay chưa khớp", hint: "Sai số tiền, mã không tồn tại hoặc chuyển thêm cho mã đã thanh toán. Tiền chưa được áp vào gói." },
  vnpay_unmatched: { title: "VNPay trừ tiền nhưng không áp được", hint: "Khoản thanh toán thứ hai cho mã đã trả, hoặc số tiền bị từ chối." },
};
const providers = { sepay: "SePay", vnpay: "VNPay", bank: "Ngân hàng" };
const actionLabels = { activated: "Đã kích hoạt gói", refunded: "Đã hoàn tiền", dismissed: "Không cần xử lý" };
const dates = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const resolveKind = (item: ReviewItem) => item.kind === "sepay_unmatched" ? "sepay" : item.kind === "vnpay_unmatched" ? "vnpay" : "payment";

/**
 * Money received without a plan in force, waiting for an admin decision, and the latest decisions.
 * Refunds are made outside GrowDesk (bank, VNPay portal); here the admin records them.
 */
export default function ReviewQueue({ items, decisions, planName, error, canManage }: {
  items: ReviewItem[]; decisions: ReviewDecision[]; planName: (code: string) => string; error: boolean;
  /** billing.manage: activate, refund, dismiss. Others see the queue read-only. */
  canManage: boolean;
}) {
  return (
    <section id="doi-soat" className="ui-card" aria-labelledby="plan-review-title">
      <div className="ui-card-head">
        <div><h2 id="plan-review-title">Cần đối soát</h2><p>Tiền đã vào tài khoản GrowDesk nhưng chưa kích hoạt được gói. Hoàn tiền thực hiện ngoài hệ thống (ngân hàng, cổng VNPay), sau đó ghi nhận tại đây.</p></div>
        {!error && items.length > 0 && <div><span className="ui-badge ui-badge-warning">{items.length} khoản</span></div>}
      </div>
      {error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh sách đối soát. Hãy chạy migration 202612020007_plan_payment_reconciliation.sql rồi tải lại trang.</p>
        : items.length === 0 ? <p className="ui-note">Không có khoản tiền nào cần đối soát.</p>
        : <ol className="pp-queue">
          {items.map((item, index) => {
            // RPC results can differ from the local schema. Never infer a payment action for an unknown row.
            if (!item || typeof item.kind !== "string" || !Object.hasOwn(kinds, item.kind)
              || typeof item.ref !== "string" || !item.ref.trim()
              || typeof item.occurred_at !== "string" || !Number.isFinite(Date.parse(item.occurred_at))) {
              return <li key={`unsupported:${index}`}>
                <h3>Chưa nhận diện được khoản đối soát</h3>
                <p className="ui-alert ui-alert-warning">Dữ liệu chưa đầy đủ hoặc loại giao dịch chưa được hỗ trợ. Vui lòng kiểm tra nguồn dữ liệu trước khi xử lý.</p>
                {typeof item?.kind === "string" && <p className="ui-note">Loại giao dịch <span className="al-code">{item.kind}</span></p>}
                {typeof item?.ref === "string" && <p className="ui-note">Mã tham chiếu <span className="al-code">{item.ref}</span></p>}
              </li>;
            }
            const kind = kinds[item.kind];
            const amountDiffers = item.expected_vnd != null && item.received_vnd != null && item.expected_vnd !== item.received_vnd;
            // What the dialog is about, so the admin does not have to look behind it.
            const subject = `${item.customer_name ?? "Không xác định được tài khoản"}, mã ${item.transfer_code ?? "—"}, đã nhận ${item.received_vnd != null ? formatPlanAmount(item.received_vnd) : "—"}.`;
            const target = <><input type="hidden" name="kind" value={resolveKind(item)} /><input type="hidden" name="ref" value={item.ref} /></>;
            return <li key={`${item.kind}:${item.ref}`}>
              <div className="pp-top"><div><h3>{kind.title}</h3><p className="ui-note">{kind.hint}</p></div><time dateTime={item.occurred_at}>{dates.format(new Date(item.occurred_at))}</time></div>
              <dl className="pp-facts">
                <div><dt>Khách</dt><dd>{item.customer_name ?? "Không xác định được tài khoản"}{item.store_name && <small>{item.store_name}</small>}</dd></div>
                <div><dt>Mã thanh toán</dt><dd>{item.transfer_code ?? "—"}{item.plan && <small>{planName(item.plan)}</small>}</dd></div>
                <div><dt>Đã nhận</dt><dd><b>{item.received_vnd != null ? formatPlanAmount(item.received_vnd) : "—"}</b>{item.expected_vnd != null && <small data-warn={amountDiffers || undefined}>Giá {formatPlanAmount(item.expected_vnd)}</small>}</dd></div>
                <div><dt>Giao dịch</dt><dd>{providers[item.provider]}{item.transaction_ref && <small>{item.transaction_ref}</small>}</dd></div>
              </dl>
              {item.has_later_payment && <p className="ui-alert ui-alert-warning">Tài khoản này đã thanh toán một yêu cầu khác sau đó. Kích hoạt thêm sẽ cộng dồn thời gian; cân nhắc hoàn tiền.</p>}
              {!canManage ? <p className="ui-note">Chỉ nhân viên tài chính hoặc quản trị viên xử lý được khoản này.</p> : <div className="pp-actions">
                {item.kind === "cancelled_paid" && item.can_activate && <FormDialog trigger="Kích hoạt gói" triggerClassName="ui-btn ui-btn-sm ui-btn-primary" title="Kích hoạt gói cho khoản này" note={subject}>
                  <form action={activatePlanPayment}>
                    <div className="ui-dialog-body al-dialog-form">
                      <input type="hidden" name="payment_id" value={item.ref} />
                      <p>Gói bắt đầu như một lần thanh toán bình thường, nối sau thời gian gói còn lại.</p>
                      <label className="ui-field"><span className="ui-required">Ghi chú</span><input className="ui-input" name="note" required minLength={3} maxLength={1000} placeholder="Ví dụ: Khách xác nhận qua Zalo, giữ khoản thanh toán" /></label>
                    </div>
                    <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit">Kích hoạt gói</button></div>
                  </form>
                </FormDialog>}
                <FormDialog trigger="Đã hoàn tiền" triggerClassName="ui-btn ui-btn-sm" title="Ghi nhận đã hoàn tiền" note={subject}>
                  <form action={resolvePlanMoney}>
                    <div className="ui-dialog-body al-dialog-form">
                      {target}<input type="hidden" name="action" value="refunded" />
                      <label className="ui-field"><span className="ui-required">Số tiền đã hoàn</span><span className="ui-group" data-align="end"><input name="amount" type="number" required min={1} max={item.received_vnd ?? undefined} step={1} defaultValue={item.received_vnd ?? undefined} /><span>₫</span></span></label>
                      <label className="ui-field"><span className="ui-required">Ghi chú</span><input className="ui-input" name="note" required minLength={3} maxLength={1000} placeholder="Ví dụ: Đã hoàn qua VCB, mã FT123" /></label>
                    </div>
                    <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit">Ghi nhận đã hoàn tiền</button></div>
                  </form>
                </FormDialog>
                <FormDialog trigger="Không cần xử lý" triggerClassName="ui-btn ui-btn-sm ui-btn-ghost" title="Đóng khoản này mà không xử lý" note={subject}>
                  <form action={resolvePlanMoney}>
                    <div className="ui-dialog-body al-dialog-form">
                      {target}<input type="hidden" name="action" value="dismissed" />
                      <label className="ui-field"><span className="ui-required">Lý do</span><input className="ui-input" name="note" required minLength={3} maxLength={1000} placeholder="Ví dụ: Đã tặng thời gian gói thay cho hoàn tiền" /></label>
                    </div>
                    <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit">Đóng khoản này</button></div>
                  </form>
                </FormDialog>
                {item.kind === "cancelled_paid" && !item.can_activate && <span className="ui-note">{amountDiffers ? "Số tiền khác giá gói: chỉ hoàn tiền được." : "Báo giá nâng cấp đã hết hạn: chỉ hoàn tiền được."}</span>}
              </div>}
            </li>;
          })}
        </ol>}
      {decisions.length > 0 && <details className="pp-history">
        <summary>Đã xử lý gần đây ({decisions.length})</summary>
        <ul className="al-rows">{decisions.map((decision) => <li key={decision.id}>
          <div><b>{decision.target}</b><small>{decision.note}</small><small>{decision.resolver}, {dates.format(new Date(decision.resolved_at))}</small></div>
          <div><span className={`ui-badge${decision.action === "activated" ? " ui-badge-success" : ""}`}>{actionLabels[decision.action]}{decision.refunded_amount_vnd != null && ` ${formatPlanAmount(decision.refunded_amount_vnd)}`}</span></div>
        </li>)}</ul>
      </details>}
    </section>
  );
}
