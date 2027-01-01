"use client";

import { useState } from "react";
import { formatMoneyInput } from "@/lib/finance";

/** Money field: shows "1.250.000" while typing, sends the digits. onValueChange reports the amount as it is typed. */
export default function MoneyInput({ name, defaultValue, label, required, id, onValueChange }: {
  name: string; defaultValue: number | null; label?: string; required?: boolean; id?: string; onValueChange?: (value: number) => void;
}) {
  const [text, setText] = useState(formatMoneyInput(defaultValue));
  return (
    <span className="ui-group" data-align="end">
      <input id={id} name={name} inputMode="numeric" autoComplete="off" required={required} aria-label={label} value={text} placeholder="0"
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, 12);
          setText(digits ? Number(digits).toLocaleString("vi-VN") : "");
          onValueChange?.(digits ? Number(digits) : 0);
        }} />
      <span aria-hidden="true">đ</span>
    </span>
  );
}
