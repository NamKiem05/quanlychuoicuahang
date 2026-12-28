const labels = ["Chọn gói", "Thanh toán", "Hoàn tất"];

/** The three steps of buying a plan, on the checkout and on the payment result. */
export default function PlanSteps({ states }: { states: ("done" | "current" | undefined)[] }) {
  return (
    <ol className="plan-steps" aria-label="Các bước đăng ký gói">
      {labels.map((label, index) => (
        <li key={label} data-state={states[index]} aria-current={states[index] === "current" ? "step" : undefined}>
          <span aria-hidden="true">{states[index] === "done" ? <svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg> : index + 1}</span>{label}
        </li>
      ))}
    </ol>
  );
}
