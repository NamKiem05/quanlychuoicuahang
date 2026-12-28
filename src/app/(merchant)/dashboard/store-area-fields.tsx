"use client";

import { useState } from "react";
import { findProvince, vietnamProvinces } from "@/lib/vietnam-provinces";

/**
 * "Tỉnh/Thành phố" then "Phường/Xã" (only the wards of the chosen province), posted as province_code
 * and ward_code. Used by the create-store form and "Cấu hình cửa hàng"; each passes its own classes.
 * The server action checks both again.
 */
export default function StoreAreaFields({ fieldClassName, labelClassName, selectClassName, initialProvince = null, initialWard = null }: {
  fieldClassName: string;
  labelClassName: string;
  selectClassName?: string;
  initialProvince?: number | null;
  initialWard?: number | null;
}) {
  const [provinceCode, setProvinceCode] = useState(initialProvince ? String(initialProvince) : "");
  const [wardCode, setWardCode] = useState(initialWard ? String(initialWard) : "");
  const province = findProvince(provinceCode);

  return <>
    <label className={fieldClassName}>
      <span className={labelClassName}>Tỉnh/Thành phố <b>*</b></span>
      <select className={selectClassName} name="province_code" required autoComplete="address-level1" value={provinceCode}
        onChange={(event) => { setProvinceCode(event.target.value); setWardCode(""); }}>
        <option value="" disabled>Chọn tỉnh/thành phố</option>
        {vietnamProvinces.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
      </select>
    </label>
    <label className={fieldClassName}>
      <span className={labelClassName}>Phường/Xã <b>*</b></span>
      <select className={selectClassName} name="ward_code" required autoComplete="address-level2" disabled={!province} value={wardCode}
        onChange={(event) => setWardCode(event.target.value)}>
        <option value="" disabled>{province ? "Chọn phường/xã" : "Chọn tỉnh/thành phố trước"}</option>
        {province?.wards.map((ward) => <option key={ward.code} value={ward.code}>{ward.name}</option>)}
      </select>
    </label>
  </>;
}
