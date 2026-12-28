"use client";

import { useState } from "react";
import { targetTypes, type HomeSectionItem, type TargetType } from "@/lib/mobile-home";

const destinations = {
  store: ["Đường dẫn cửa hàng (slug)", "Tên định danh trong đường dẫn cửa hàng"],
  product: ["Đường dẫn món", "slug-cửa-hàng/id-món"],
  search: ["Từ khóa tìm kiếm", "Để trống để mở tìm kiếm"],
  category: ["Từ khóa danh mục", "Nhập từ khóa"],
  url: ["Địa chỉ trang web", "https://"],
} as const;

export default function Navigation({
  item,
  categories,
  fallback = "search",
  onType,
}: {
  item?: HomeSectionItem;
  categories: { slug: string; name: string }[];
  fallback?: TargetType | "";
  onType?: (type: TargetType | "") => void;
}) {
  const [type, setType] = useState<TargetType | "">(item ? (item.target_type ?? "") : fallback);
  const [values, setValues] = useState<Record<string, string>>({
    [item?.target_type ?? ""]: item?.target_value ?? "",
  });
  const value = values[type] ?? "";
  const change = (next: string) => setValues({ ...values, [type]: next });
  const keyword = type === "category" || type === "search";
  return (
    <div className="ui-form-grid">
      <label className="ui-field">
        Hành động khi nhấn
        <select
          className="ui-select"
          name="target_type"
          value={type}
          onChange={(e) => {
            const next = e.target.value as typeof type;
            setType(next);
            onType?.(next);
          }}
        >
          <option value="">Không làm gì</option>
          {Object.entries(targetTypes).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {type === "business_category" ? (
        <label className="ui-field">
          Ngành hàng
          <select className="ui-select" name="target_value" required value={value} onChange={(e) => change(e.target.value)}>
            <option value="">Chọn ngành hàng</option>
            {value && !categories.some((c) => c.slug === value) && <option value={value}>{value}</option>}
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : type && type !== "promotion" ? (
        <label className="ui-field">
          {destinations[type][0]}
          <input
            className="ui-input"
            key={type}
            name="target_value"
            type={type === "url" ? "url" : "text"}
            required={!keyword}
            placeholder={destinations[type][1]}
            maxLength={keyword ? 80 : 500}
            value={value}
            onChange={(e) => change(e.target.value)}
            pattern={type === "url" ? "https://.+" : undefined}
          />
        </label>
      ) : (
        <p className="ui-note mh-nav-note">
          {type ? "Mở thẳng trang ưu đãi trên ứng dụng." : "Chỉ hiển thị nội dung, không mở trang khác."}
        </p>
      )}
    </div>
  );
}
