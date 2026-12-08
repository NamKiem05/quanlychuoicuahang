/**
 * "Vòng đời gói" panel of the business report: paying accounts, new, back, churn and trial conversion,
 * from get_admin_plan_lifecycle (migration 202612090002). Written for a reader who does not know the
 * SaaS terms: a one-sentence summary first, plain labels, and a short "how to read" list under the table.
 */
export type LifecycleMonth = {
  month_start_date: string; paying_start: number; paying_end: number; new_paid: number; returned: number;
  churned: number; pending: number; grants: number;
};
export type PlanLifecycle = {
  month: string; grace_days: number; current: LifecycleMonth; months: LifecycleMonth[];
  trials: { started: number; converted: number; in_trial: number; not_converted: number } | null;
};

const number = new Intl.NumberFormat("vi-VN");
const percent = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const monthLabel = (value: string) => `${value.slice(5, 7)}/${value.slice(0, 4)}`;
/** Share of a whole, or null when the whole is 0 (shown as "—", never as 0 %). */
const share = (part: number, whole: number) => whole > 0 ? percent.format(part / whole) : "—";

/** "Trong tháng có 1 chủ quán mới, 1 chủ quán quay lại và 1 chủ quán không gia hạn." (only the non-zero parts) */
function changesSentence(m: LifecycleMonth, isCurrentMonth: boolean) {
  const parts = [
    m.new_paid > 0 && `${number.format(m.new_paid)} chủ quán mới trả phí`,
    m.returned > 0 && `${number.format(m.returned)} chủ quán quay lại`,
    m.churned > 0 && `${number.format(m.churned)} chủ quán không gia hạn`,
  ].filter(Boolean) as string[];
  const lead = isCurrentMonth ? "Từ đầu tháng đến nay" : "Trong tháng";
  if (parts.length === 0) return `${lead} không có chủ quán nào bắt đầu, quay lại hay ngừng trả phí.`;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} và ${parts[parts.length - 1]}`;
  return `${lead} có ${list}.`;
}

export default function PlanLifecyclePanel({ data, isCurrentMonth }: { data: PlanLifecycle; isCurrentMonth: boolean }) {
  const m = data.current;
  const trials = data.trials ?? { started: 0, converted: 0, in_trial: 0, not_converted: 0 };
  const decided = trials.converted + trials.not_converted;
  const label = monthLabel(data.month);
  const day1 = `1/${Number(data.month.slice(5, 7))}`;

  return <section className="reports-panel reports-lifecycle" aria-labelledby="reports-lifecycle-title">
    <div className="reports-panel-heading"><div>
      <h2 id="reports-lifecycle-title">Vòng đời gói</h2>
      <p>Có bao nhiêu chủ quán đang trả tiền, ai mới đến, ai quay lại và ai ngừng trả phí trong tháng {label}.</p>
    </div></div>

    <p className="reports-lifecycle-summary">
      Ngày {day1} có <b>{number.format(m.paying_start)} chủ quán</b> đang trả phí. {changesSentence(m, isCurrentMonth)}{" "}
      {isCurrentMonth ? "Hiện tại" : "Cuối tháng"} có <b>{number.format(m.paying_end)} chủ quán</b> đang trả phí.
      {m.pending > 0 && <> {number.format(m.pending)} chủ quán vừa hết hạn, còn trong {data.grace_days} ngày chờ gia hạn.</>}
    </p>

    <div className="reports-lifecycle-figures">
      <div><small>ĐANG TRẢ PHÍ NGÀY {day1}</small><strong>{number.format(m.paying_start)}</strong>
        <p>{isCurrentMonth ? "Hiện tại" : "Cuối tháng"}: {number.format(m.paying_end)} chủ quán</p></div>
      <div><small>MỚI TRẢ PHÍ LẦN ĐẦU</small><strong>{number.format(m.new_paid)}</strong>
        <p>Quay lại sau khi đã ngừng: {number.format(m.returned)}</p></div>
      <div data-tone="churn"><small>KHÔNG GIA HẠN</small><strong>{number.format(m.churned)}</strong>
        <p>{m.paying_start > 0 ? `${share(m.churned, m.paying_start)} số chủ quán đầu tháng` : "Đầu tháng chưa có ai trả phí"}
          {m.pending > 0 ? ` · ${number.format(m.pending)} đang chờ gia hạn` : ""}</p></div>
      <div><small>DÙNG THỬ RỒI TRẢ PHÍ</small><strong>{share(trials.converted, decided)}</strong>
        <p>{trials.started === 0 ? "Không ai bắt đầu dùng thử trong tháng"
          : `${number.format(trials.converted)}/${number.format(trials.started)} người dùng thử đã trả phí${trials.in_trial > 0 ? ` · ${number.format(trials.in_trial)} còn đang dùng thử` : ""}`}</p></div>
    </div>

    <div className="reports-lifecycle-table">
      <table>
        <caption className="sr-only">Vòng đời gói 12 tháng đến tháng {label}</caption>
        <thead><tr>
          <th scope="col">Tháng</th>
          <th scope="col">Đang trả phí<small>ngày 1</small></th>
          <th scope="col">Mới<small>trả phí lần đầu</small></th>
          <th scope="col">Quay lại<small>sau khi đã ngừng</small></th>
          <th scope="col">Không gia hạn<small>ngừng trả phí</small></th>
          <th scope="col">% không gia hạn<small>so với ngày 1</small></th>
          <th scope="col">Được tặng<small>Admin tặng gói</small></th>
        </tr></thead>
        <tbody>{[...data.months].reverse().map((row) => <tr key={row.month_start_date} aria-current={row.month_start_date === data.month ? "true" : undefined}>
          <th scope="row">{monthLabel(row.month_start_date)}</th>
          <td>{number.format(row.paying_start)}</td>
          <td>{number.format(row.new_paid)}</td>
          <td>{number.format(row.returned)}</td>
          <td>{number.format(row.churned)}{row.pending > 0 && <small> +{number.format(row.pending)} chờ gia hạn</small>}</td>
          <td>{share(row.churned, row.paying_start)}</td>
          <td>{number.format(row.grants)}</td>
        </tr>)}</tbody>
      </table>
    </div>

    <div className="reports-lifecycle-help">
      <h3>Cách đọc</h3>
      <ul>
        <li><b>Đang trả phí ngày 1:</b> số chủ quán còn hạn gói trả tiền vào ngày đầu tháng. Gói dùng thử và gói Admin tặng không tính.</li>
        <li><b>Mới:</b> chủ quán trả tiền lần đầu tiên. <b>Quay lại:</b> chủ quán từng ngừng, nay trả tiền lại.</li>
        <li><b>Không gia hạn:</b> chủ quán hết hạn gói trong tháng mà không trả tiền tiếp. Hệ thống không có nút hủy gói, nên không gia hạn chính là hủy.</li>
        <li><b>Chờ gia hạn:</b> gói vừa hết hạn chưa quá {data.grace_days} ngày, chủ quán vẫn có thể gia hạn. Gia hạn trễ trong {data.grace_days} ngày vẫn tính là gia hạn bình thường.</li>
        <li><b>Dùng thử rồi trả phí:</b> trong số người bắt đầu dùng thử trong tháng, bao nhiêu phần trăm đã trả tiền (trước khi hết dùng thử + {data.grace_days} ngày). Người còn đang dùng thử chưa tính vào tỷ lệ.</li>
        <li>Một chủ quán có nhiều cửa hàng vẫn tính là một, vì gói thuộc về tài khoản chủ quán.</li>
      </ul>
    </div>
  </section>;
}
