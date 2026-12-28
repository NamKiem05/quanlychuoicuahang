"use client";

import { useId, useState, type ReactNode } from "react";

export type PlanPeriodTab = { months: number; label: string; content: ReactNode };

/**
 * "Thanh toán theo tháng / theo năm": shows the plans of one billing period at a time. Only used when
 * the catalog sells plans of more than one length; the cards are rendered on the server and passed in.
 */
export default function PlanPeriodTabs({ tabs, initialMonths }: { tabs: PlanPeriodTab[]; initialMonths: number }) {
  const [months, setMonths] = useState(initialMonths);
  const id = useId();
  const active = tabs.find((tab) => tab.months === months) ?? tabs[0];
  return (
    <>
      <div className="ui-segmented merchant-plan-periods" role="tablist" aria-label="Kỳ thanh toán">
        {tabs.map((tab) => (
          <button key={tab.months} type="button" role="tab" id={`${id}-${tab.months}`} aria-selected={tab === active} aria-current={tab === active ? "true" : undefined}
            aria-controls={`${id}-panel`} onClick={() => setMonths(tab.months)}>{tab.label}</button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${active.months}`}>{active.content}</div>
    </>
  );
}
