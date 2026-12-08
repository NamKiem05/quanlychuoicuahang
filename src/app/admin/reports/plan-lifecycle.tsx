/**
 * "Vòng đời gói" panel of the business report: paying accounts, new, back, churn and trial conversion,
 * from get_admin_plan_lifecycle (migration 202612090002). The rules (7-day grace, admin grants apart)
 * are explained under the numbers so the figures can be read without the SQL.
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

export default function PlanLifecyclePanel({ data, isCurrentMonth }: { data: PlanLifecycle; isCurrentMonth: boolean }) {
  const m = data.current;
  const trials = data.trials ?? { started: 0, converted: 0, in_trial: 0, not_converted: 0 };
  const decided = trials.converted + trials.not_converted;
  const label = monthLabel(data.month);

  return <section className="reports-panel reports-lifecycle" aria-labelledby="reports-lifecycle-title">
    <div className="reports-panel-heading"><div>
      <h2 id="reports-lifecycle-title">Vòng đời gói</h2>
      <p>Tài khoản chủ cửa hàng trả phí trong tháng {label}{isCurrentMonth ? ", tính đến hôm nay" : ""}.</p>
    </div></div>

    <div className="reports-lifecycle-figures">
      <div><small>ĐANG TRẢ PHÍ ĐẦU THÁNG</small><strong>{number.format(m.paying_start)}</strong>
        <p>{isCurrentMonth ? "Hiện tại" : "Cuối tháng"}: {number.format(m.paying_end)} tài khoản</p></div>
      <div><small>MỚI TRẢ PHÍ</small><strong>{number.format(m.new_paid)}</strong>
        <p>Quay lại sau khi rời bỏ: {number.format(m.returned)}</p></div>
      <div data-tone="churn"><small>RỜI BỎ</small><strong>{number.format(m.churned)}</strong>
        <p>Tỷ lệ rời bỏ: {share(m.churned, m.paying_start)}{m.pending > 0 ? ` · ${number.format(m.pending)} đang trong ân hạn` : ""}</p></div>
      <div><small>DÙNG THỬ → TRẢ PHÍ</small><strong>{share(trials.converted, decided)}</strong>
        <p>{number.format(trials.started)} bắt đầu dùng thử · {number.format(trials.converted)} đã trả phí{trials.in_trial > 0 ? ` · ${number.format(trials.in_trial)} đang dùng thử` : ""}</p></div>
    </div>

    <div className="reports-lifecycle-table">
      <table>
        <caption className="sr-only">Vòng đời gói 12 tháng đến tháng {label}</caption>
        <thead><tr><th scope="col">Tháng</th><th scope="col">Đầu tháng</th><th scope="col">Mới</th><th scope="col">Quay lại</th><th scope="col">Rời bỏ</th><th scope="col">Tỷ lệ rời bỏ</th><th scope="col">Tặng gói</th></tr></thead>
        <tbody>{[...data.months].reverse().map((row) => <tr key={row.month_start_date} aria-current={row.month_start_date === data.month ? "true" : undefined}>
          <th scope="row">{monthLabel(row.month_start_date)}</th>
          <td>{number.format(row.paying_start)}</td>
          <td>{number.format(row.new_paid)}</td>
          <td>{number.format(row.returned)}</td>
          <td>{number.format(row.churned)}{row.pending > 0 && <small> +{number.format(row.pending)} chờ</small>}</td>
          <td>{share(row.churned, row.paying_start)}</td>
          <td>{number.format(row.grants)}</td>
        </tr>)}</tbody>
      </table>
    </div>

    <p className="reports-explanation">
      Chỉ tính gói trả tiền thật; gói dùng thử và gói Admin tặng không tính là trả phí (gói tặng đếm riêng ở cột Tặng gói).
      Gia hạn trễ trong vòng {data.grace_days} ngày vẫn tính là gia hạn. Gói hết hạn chưa quá {data.grace_days} ngày là &ldquo;chờ&rdquo;:
      chưa tính rời bỏ vì chủ quán còn có thể gia hạn. Rời bỏ là tài khoản đang trả phí vào ngày 1 mà gói hết hạn trong tháng
      và không gia hạn; hệ thống không có thao tác hủy gói nên hết hạn không gia hạn chính là hủy gói. Dùng thử → trả phí tính
      theo các lượt dùng thử bắt đầu trong tháng, trả phí trước khi hết dùng thử + {data.grace_days} ngày; tỷ lệ chỉ tính các lượt đã có kết quả.
    </p>
  </section>;
}
