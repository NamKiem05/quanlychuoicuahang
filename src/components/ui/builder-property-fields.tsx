"use client";

import { builderDefinition, validBuilderHref, validPageOgImage, type BuilderBlock } from "@/lib/theme-pages";

export default function BuilderPropertyFields({ builder, onChange, include }: {
  builder: BuilderBlock;
  onChange: (builder: BuilderBlock) => void;
  include?: readonly string[];
}) {
  return Object.entries(builderDefinition(builder.type).fields).filter(([key]) => !include || include.includes(key)).map(([key, field]) => {
    const value = builder.props[key];
    const change = (next: string | number) => onChange({ ...builder, props: { ...builder.props, [key]: next } });
    const link = field.type === "url" || field.type === "imageUrl";
    const invalid = link && typeof value === "string" && value !== ""
      && !(field.type === "url" ? validBuilderHref(value) : validPageOgImage(value));
    return <label key={key}>{field.label}
      {field.type === "textarea" ? <textarea value={value} maxLength={field.max} onChange={event => change(event.target.value)} />
        : field.type === "number" ? <select value={value} onChange={event => change(Number(event.target.value))}>
          {Array.from({ length: field.max }, (_, index) => <option key={index}>{index + 1}</option>)}
        </select> : <input value={value} maxLength={field.max} aria-invalid={invalid || undefined}
          inputMode={link ? "url" : undefined} onChange={event => change(event.target.value)} />}
      {invalid && <small>{field.type === "imageUrl" ? "Nhập địa chỉ ảnh HTTPS hợp lệ." : "Nhập đường dẫn bắt đầu bằng /, # hoặc https://."}</small>}
    </label>;
  });
}
