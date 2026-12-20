import { formatPlanAmount } from "@/lib/merchant-plans";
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
    <section id="doi-soat" className="plan-review" aria-labelledby="plan-review-title">
      <header className="plan-review-heading">
        <div>
          <h2 id="plan-review-title">Cần đối soát <span className="plan-review-count" data-empty={items.length === 0 || undefined}>{items.length}</span></h2>
          <p>Tiền đã vào tài khoản GrowDesk nhưng chưa kích hoạt được gói. Hoàn tiền thực hiện ngoài hệ thống (ngân hàng, cổng VNPay), sau đó ghi nhận tại đây.</p>
        </div>
      </header>
      {error ? <p className="plan-review-empty" role="alert">Chưa tải được danh sách đối soát. Hãy chạy migration 202612020007_plan_payment_reconciliation.sql rồi tải lại trang.</p>
        : items.length === 0 ? <p className="plan-review-empty">Không có khoản tiền nào cần đối soát.</p>
        : <ol className="plan-review-list">
          {items.map((item, index) => {
            // RPC results can differ from the local schema. Never infer a payment action for an unknown row.
            if (!item || typeof item.kind !== "string" || !Object.hasOwn(kinds, item.kind)
              || typeof item.ref !== "string" || !item.ref.trim()
              || typeof item.occurred_at !== "string" || !Number.isFinite(Date.parse(item.occurred_at))) {
              return <li key={`unsupported:${index}`} className="plan-review-item">
                <strong>Chưa nhận diện được khoản đối soát</strong>
                <p className="plan-review-warning">Dữ liệu chưa đầy đủ hoặc loại giao dịch chưa được hỗ trợ. Vui lòng kiểm tra nguồn dữ liệu trước khi xử lý.</p>
                {typeof item?.kind === "string" && <p>Loại giao dịch <code>{item.kind}</code></p>}
                {typeof item?.ref === "string" && <p>Mã tham chiếu <code>{item.ref}</code></p>}
              </li>;
            }
            const kind = kinds[item.kind];
            const amountDiffers = item.expected_vnd != null && item.received_vnd != null && item.expected_vnd !== item.received_vnd;
            return <li key={`${item.kind}:${item.ref}`} className="plan-review-item" data-kind={item.kind}>
              <div className="plan-review-item-head">
                <strong>{kind.title}</strong>
                <time dateTime={item.occurred_at}>{dates.format(new Date(item.occurred_at))}</time>
              </div>
              <p className="plan-review-hint">{kind.hint}</p>
              <dl className="plan-review-facts">
                <div><dt>Khách</dt><dd>{item.customer_name ?? "Không xác định được tài khoản"}{item.store_name && <small>{item.store_name}</small>}</dd></div>
                <div><dt>Mã thanh toán</dt><dd><code>{item.transfer_code ?? "—"}</code>{item.plan && <small>{planName(item.plan)}</small>}</dd></div>
                <div><dt>Đã nhận</dt><dd><b>{item.received_vnd != null ? formatPlanAmount(item.received_vnd) : "—"}</b>{item.expected_vnd != null && <small data-warn={amountDiffers || undefined}>Giá {formatPlanAmount(item.expected_vnd)}</small>}</dd></div>
                <div><dt>Giao dịch</dt><dd>{providers[item.provider]}{item.transaction_ref && <small><code>{item.transaction_ref}</code></small>}</dd></div>
              </dl>
              {item.has_later_payment && <p className="plan-review-warning">Tài khoản này đã thanh toán một yêu cầu khác sau đó. Kích hoạt thêm sẽ cộng dồn thời gian; cân nhắc hoàn tiền.</p>}
              {!canManage ? <p className="plan-review-blocked">Chỉ nhân viên tài chính hoặc quản trị viên xử lý được khoản này.</p> : <div className="plan-review-actions">
                {item.kind === "cancelled_paid" && (item.can_activate
                  ? <details>
                      <summary className="is-primary">Kích hoạt gói</summary>
                      <form action={activatePlanPayment}>
                        <input type="hidden" name="payment_id" value={item.ref} />
                        <label>Ghi chú<input name="note" required minLength={3} maxLength={1000} placeholder="Ví dụ: Khách xác nhận qua Zalo, giữ khoản thanh toán" /></label>
                        <p>Gói bắt đầu như một lần thanh toán bình thường (nối sau thời gian gói còn lại).</p>
                        <button type="submit">Xác nhận kích hoạt</button>
                      </form>
                    </details>
                  : <span className="plan-review-blocked">{amountDiffers ? "Số tiền khác giá gói: chỉ hoàn tiền được." : "Báo giá nâng cấp đã hết hạn: chỉ hoàn tiền được."}</span>)}
                <details>
                  <summary>Đã hoàn tiền</summary>
                  <form action={resolvePlanMoney}>
                    <input type="hidden" name="kind" value={resolveKind(item)} />
                    <input type="hidden" name="ref" value={item.ref} />
                    <input type="hidden" name="action" value="refunded" />
                    <label>Số tiền đã hoàn (₫)<input name="amount" type="number" required min={1} max={item.received_vnd ?? undefined} step={1} defaultValue={item.received_vnd ?? undefined} /></label>
                    <label>Ghi chú<input name="note" required minLength={3} maxLength={1000} placeholder="Ví dụ: Đã hoàn qua VCB, mã FT123…" /></label>
                    <button type="submit">Ghi nhận đã hoàn tiền</button>
                  </form>
                </details>
                <details>
                  <summary>Không cần xử lý</summary>
                  <form action={resolvePlanMoney}>
                    <input type="hidden" name="kind" value={resolveKind(item)} />
                    <input type="hidden" name="ref" value={item.ref} />
                    <input type="hidden" name="action" value="dismissed" />
                    <label>Lý do<input name="note" required minLength={3} maxLength={1000} placeholder="Ví dụ: Đã tặng thời gian gói thay cho hoàn tiền" /></label>
                    <button type="submit">Đóng mục này</button>
                  </form>
                </details>
              </div>}
            </li>;
          })}
        </ol>}
      {decisions.length > 0 && <details className="plan-review-history">
        <summary>Đã xử lý gần đây ({decisions.length})</summary>
        <ul>{decisions.map((decision) => <li key={decision.id}>
          <span data-action={decision.action}>{actionLabels[decision.action]}{decision.refunded_amount_vnd != null && ` ${formatPlanAmount(decision.refunded_amount_vnd)}`}</span>
          <code>{decision.target}</code>
          <p>{decision.note}</p>
          <small>{decision.resolver} · {dates.format(new Date(decision.resolved_at))}</small>
        </li>)}</ul>
      </details>}
    </section>
  );
}
