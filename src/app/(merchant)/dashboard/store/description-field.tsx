"use client";

import { useState } from "react";

const MAX = 500;

/** Store introduction shown on the storefront, with a live character count. */
export default function DescriptionField({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <label className="ui-field">Giới thiệu quán
      <textarea className="ui-textarea" name="description" rows={4} maxLength={MAX} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Ví dụ: Cơm nhà nấu mỗi ngày, nguyên liệu chợ sáng. Giao nhanh trong 3 km." />
      <span className="ui-hint shop-counter"><span>Hiện ở đầu website và mục &quot;Về quán&quot;.</span><span>{value.length}/{MAX}</span></span>
    </label>
  );
}
