"use client";

import { useState } from "react";

function makeSlug(value: string) {
  return value.toLocaleLowerCase("vi-VN").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-$/, "");
}

/** Store name and link: the link follows the name until the owner edits it. */
export default function StoreNameFields({ urlPrefix }: { urlPrefix: string }) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [manual, setManual] = useState(false);
  return <>
    <label className="onboard-field">
      <span className="onboard-label">Tên cửa hàng <b>*</b></span>
      <input name="name" required minLength={2} maxLength={120} placeholder="Ví dụ: Bếp Nhà Mino" autoComplete="organization" value={name} onChange={(event) => { const value = event.target.value; setName(value); if (!manual) setSlug(makeSlug(value)); }} />
    </label>
    <label className="onboard-field">
      <span className="onboard-label">Đường dẫn cửa hàng</span>
      <span className="onboard-slug">
        {urlPrefix && <span className="onboard-slug-prefix">{urlPrefix}</span>}
        <input name="slug" maxLength={80} placeholder="bep-nha-mino" value={slug} onChange={(event) => { const value = event.target.value; setSlug(value); setManual(value !== ""); }} />
      </span>
      <span className="onboard-hint">Tự tạo từ tên cửa hàng. Khách sẽ dùng đường dẫn này để đặt món.</span>
    </label>
  </>;
}
