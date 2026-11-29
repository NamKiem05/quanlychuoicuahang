"use client";

import { bannerImageRatios, productDetailPanels, type ProductDetailAppearance, type ProductDetailPanel } from "@/lib/theme-pages";
import BlockAppearanceFields from "./block-appearance-fields";

export default function ProductDetailFields({ panel, value, onChange }: {
  panel: ProductDetailPanel;
  value?: ProductDetailAppearance;
  onChange: (value: ProductDetailAppearance) => void;
}) {
  const gallery = value?.gallery ?? {};
  const purchase = value?.purchase ?? {};
  function updateGallery(patch: NonNullable<ProductDetailAppearance["gallery"]>) {
    const next = { ...gallery, ...patch };
    for (const key of Object.keys(next) as (keyof typeof next)[]) if (next[key] === undefined) delete next[key];
    onChange({ ...value, gallery: next });
  }
  function updatePurchase(patch: NonNullable<ProductDetailAppearance["purchase"]>) {
    const next = { ...purchase, ...patch };
    for (const key of Object.keys(next) as (keyof typeof next)[]) if (next[key] === undefined) delete next[key];
    onChange({ ...value, purchase: next });
  }
  if (panel === "gallery") return <>
    <label>Tỷ lệ ảnh<select value={gallery.ratio ?? ""} onChange={event => updateGallery({ ratio: (event.target.value || undefined) as typeof gallery.ratio })}>
      <option value="">Mặc định</option>
      {Object.entries(bannerImageRatios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label>Vị trí ảnh trên màn hình rộng
      <select value={gallery.position ?? ""} onChange={event => updateGallery({ position: (event.target.value || undefined) as typeof gallery.position })}>
        <option value="">Mặc định</option><option value="left">Bên trái</option><option value="right">Bên phải</option>
      </select>
    </label>
    <label>Cách hiển thị ảnh
      <select value={gallery.fit ?? ""} onChange={event => updateGallery({ fit: (event.target.value || undefined) as typeof gallery.fit })}>
        <option value="">Mặc định</option><option value="cover">Lấp đầy khung</option><option value="contain">Hiện toàn bộ ảnh</option>
      </select>
    </label>
  </>;
  if (panel === "title" || panel === "price") {
    const key = panel === "title" ? "titleSize" : "priceSize";
    return <label>Cỡ chữ
      <select value={purchase[key] ?? ""} onChange={event => updatePurchase({ [key]: event.target.value ? Number(event.target.value) : undefined })}>
        <option value="">Mặc định</option>
        {Array.from({ length: 61 }, (_, i) => i + 12).map(size => <option key={size} value={size}>{size} px</option>)}
      </select>
    </label>;
  }
  if (panel === "options") return <label>Bố trí lựa chọn sản phẩm
      <select value={purchase.options ?? ""} onChange={event => updatePurchase({ options: (event.target.value || undefined) as typeof purchase.options })}>
        <option value="">Mặc định</option><option value="wrap">Ngang và tự xuống dòng</option><option value="stack">Mỗi lựa chọn một hàng</option>
      </select>
    </label>;
  if (panel === "description" || panel === "reviews") {
    const content = value?.content ?? {};
    const settings = content[panel] ?? {};
    function updateContent(next: NonNullable<ProductDetailAppearance["content"]>) {
      onChange({ ...value, content: next });
    }
    return <>
      <label>Tiêu đề
        <input maxLength={60} value={settings.title ?? ""} placeholder={productDetailPanels[panel]} onChange={event => {
          const next = { ...settings };
          if (event.target.value.trim()) next.title = event.target.value;
          else delete next.title;
          updateContent({ ...content, [panel]: next });
        }} />
      </label>
      {panel === "description" ? <label>Cỡ chữ nội dung
        <select value={content.description?.fontSize ?? ""} onChange={event => {
          const description = { ...content.description };
          if (event.target.value) description.fontSize = Number(event.target.value);
          else delete description.fontSize;
          updateContent({ ...content, description });
        }}>
          <option value="">Mặc định</option>
          {Array.from({ length: 21 }, (_, index) => index + 12).map(size => <option key={size} value={size}>{size} px</option>)}
        </select>
      </label> : <>
        <label>Số đánh giá hiển thị
          <select value={content.reviews?.limit ?? 5} onChange={event => updateContent({
            ...content, reviews: { ...content.reviews, limit: Number(event.target.value) },
          })}>
            {Array.from({ length: 10 }, (_, index) => index + 1).map(count => <option key={count}>{count}</option>)}
          </select>
        </label>
        <label>Cách hiển thị điểm
          <select value={content.reviews?.rating ?? "stars"} onChange={event => updateContent({
            ...content, reviews: { ...content.reviews, rating: event.target.value === "score" ? "score" : "stars" },
          })}><option value="stars">Biểu tượng sao</option><option value="score">Điểm trên 5</option></select>
        </label>
      </>}
      <label>Thứ tự hai vùng
        <select value={content.reviewsFirst ? "reviews" : "description"} onChange={event =>
          updateContent({ ...content, reviewsFirst: event.target.value === "reviews" })}>
          <option value="description">Mô tả trước</option><option value="reviews">Đánh giá trước</option>
        </select>
      </label>
      <BlockAppearanceFields showButtonColor={false} value={settings.appearance} onChange={appearance => {
        const next = { ...settings };
        if (appearance) next.appearance = appearance;
        else delete next.appearance;
        updateContent({ ...content, [panel]: next });
      }} />
    </>;
  }
  const key = panel === "buttons" ? "buttons" : "appearance";
  return <BlockAppearanceFields value={purchase[key]} onChange={appearance => updatePurchase({ [key]: appearance })} />;
}
