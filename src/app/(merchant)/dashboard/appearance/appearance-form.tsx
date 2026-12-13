"use client";

import Image from "next/image";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { getSupabaseEnv } from "@/lib/supabase/env";
import {
  layoutPresets,
  storeThemes,
  selectableStorefrontStyles,
  storefrontSections,
  type StoreThemePreset,
  type StorefrontLayoutPreset,
  type StorefrontSection,
  type StorefrontStyle,
} from "@/lib/store-appearance";
import { brandColorStyle, normalizeBrandColor, whiteTextContrast } from "@/lib/brand-color";
import { formatBytes, maxInputBytes, prepareImageUpload, uploadTypes } from "@/lib/image-compress";
import { saveStoreAppearance } from "../actions";
import "@/components/storefront/storefront-styles.css";
import "./banner-images.css";
import "./appearance-v2.css";
import { storeHref } from "@/lib/store-url";

const bucketName = "product-images";

function describeUploadFailure(error: unknown) {
  const details = error && typeof error === "object"
    ? error as { message?: unknown; statusCode?: unknown; name?: unknown }
    : {};
  const message = typeof details.message === "string" ? details.message : String(error ?? "Lỗi không xác định");
  const normalized = message.toLocaleLowerCase("en-US");
  const statusCode = String(details.statusCode ?? "");

  if (normalized.includes("bucket not found") || statusCode === "404") {
    return "Không tìm thấy kho ảnh product-images. Hãy chạy migration 005 (202611140005_product_images.sql) trong Supabase.";
  }
  if (
    normalized.includes("row-level security") ||
    normalized.includes("permission denied") ||
    normalized.includes("not authorized") ||
    normalized.includes("unauthorized") ||
    statusCode === "403"
  ) {
    return "Supabase từ chối quyền tải ảnh. Kiểm tra migration 005 đã chạy và tài khoản đang đăng nhập là thành viên cửa hàng.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("networkerror") || normalized.includes("fetch failed")) {
    return "Không kết nối được tới Supabase Storage. Kiểm tra mạng và NEXT_PUBLIC_SUPABASE_URL trong .env.local.";
  }
  if (normalized.includes("randomuuid") || normalized.includes("crypto")) {
    return "Trình duyệt không tạo được tên tệp an toàn. Hãy cập nhật trình duyệt hoặc dùng localhost/HTTPS rồi thử lại.";
  }

  return `Supabase Storage báo lỗi${statusCode ? ` (${statusCode})` : ""}: ${message.slice(0, 150)}`;
}

function getTemporaryAppearancePath(url: string, storageUrl: string, storeId: string, kind: "logo" | "banner") {
  const prefix = storageUrl.replace(/\/$/, "") + "/storage/v1/object/public/" + bucketName + "/";
  if (!url.startsWith(prefix)) return null;

  try {
    const path = decodeURIComponent(url.slice(prefix.length));
    const parts = path.split("/");
    if (parts.length !== 2 || parts[0] !== storeId || !parts[1]?.startsWith(`branding-${kind}-`)) return null;
    return path;
  } catch {
    return null;
  }
}

function removeTemporaryImage(url: string, storeId: string, kind: "logo" | "banner") {
  const env = getSupabaseEnv();
  const path = getTemporaryAppearancePath(url, env.url, storeId, kind);
  if (!path) return;
  void (async () => {
    try {
      const supabase = createClient();
      await supabase.storage.from(bucketName).remove([path]);
    } catch {
      // A leftover draft upload is harmless; the saved store image is untouched.
    }
  })();
}

function AppearanceImageField({
  storeId,
  kind,
  label,
  hint,
  value,
  savedUrls,
  onChange,
  onUploadingChange,
}: {
  storeId: string;
  kind: "logo" | "banner";
  label: string;
  hint: string;
  value: string;
  savedUrls: string[];
  onChange: (url: string) => void;
  onUploadingChange: (uploading: boolean) => void;
}) {
  const { pending } = useFormStatus();
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  async function upload(file: File) {
    if (!uploadTypes[file.type]) {
      setMessage("Chỉ nhận ảnh JPG, PNG hoặc WebP.");
      setError(true);
      return;
    }
    if (file.size > maxInputBytes) {
      setMessage("Ảnh cần nhỏ hơn 20 MB.");
      setError(true);
      return;
    }

    setUploading(true);
    onUploadingChange(true);
    setMessage("Đang nén và tải ảnh lên...");
    setError(false);
    try {
      // Logo is shown at most ~180 px; the banner spans the page width.
      const prepared = await prepareImageUpload(file, { maxSide: kind === "logo" ? 512 : 1920 });
      if (!prepared) {
        setMessage("Ảnh quá lớn và trình duyệt chưa nén được. Hãy chọn ảnh nhỏ hơn 5 MB.");
        setError(true);
        return;
      }
      const supabase = createClient();
      const randomId = typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(36)).join("-");
      const objectPath = `${storeId}/branding-${kind}-${randomId}.${prepared.extension}`;
      const { error: uploadError } = await supabase.storage.from(bucketName).upload(objectPath, prepared.blob, {
        cacheControl: "3600",
        contentType: prepared.type,
        upsert: false,
      });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from(bucketName).getPublicUrl(objectPath);
      if (value && !savedUrls.includes(value)) removeTemporaryImage(value, storeId, kind);
      onChange(data.publicUrl);
      setMessage(`Đã tải ảnh lên${prepared.compressed ? ` (đã nén từ ${formatBytes(file.size)} còn ${formatBytes(prepared.blob.size)})` : ""}. Bấm Lưu giao diện để áp dụng.`);
    } catch (uploadError) {
      console.error("Store appearance image upload failed", uploadError);
      setMessage(describeUploadFailure(uploadError));
      setError(true);
    } finally {
      setUploading(false);
      onUploadingChange(false);
    }
  }

  function clearImage() {
    if (value && !savedUrls.includes(value)) removeTemporaryImage(value, storeId, kind);
    onChange("");
    setMessage("Ảnh sẽ được gỡ khỏi website sau khi bạn lưu giao diện.");
    setError(false);
  }

  return (
    <div className={`appearance-image-field appearance-image-${kind}`}>
      <div className="appearance-image-copy"><b>{label}</b><span>{hint}</span></div>
      <div className="appearance-image-preview">
        {value
          ? <Image src={value} alt={`Xem trước ${label.toLocaleLowerCase("vi-VN")}`} width={kind === "logo" ? 180 : 640} height={kind === "logo" ? 180 : 240} unoptimized />
          : <span>{kind === "logo" ? "Logo cửa hàng" : "Ảnh bìa cửa hàng"}</span>}
      </div>
      <div className="appearance-image-actions">
        <label className="secondary-submit appearance-file-button">
          {uploading ? "Đang tải ảnh..." : value ? "Chọn ảnh khác" : "Tải ảnh lên"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={`Tải ảnh cho ${label.toLocaleLowerCase("vi-VN")}`}
            disabled={uploading || pending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
              event.currentTarget.value = "";
            }}
          />
        </label>
        {value && <button className="product-image-remove" type="button" aria-label={`Gỡ ${label.toLocaleLowerCase("vi-VN")}`} disabled={uploading || pending} onClick={clearImage}>Gỡ ảnh</button>}
      </div>
      {message && <span className={`product-image-status${error ? " is-error" : ""}`} role="status">{message}</span>}
    </div>
  );
}

export default function AppearanceForm({
  storeId,
  storeName,
  storeSlug,
  initialVersion,
  initialLogoUrl,
  initialBannerUrls,
  bannerLimit,
  initialTheme,
  initialBrandColor,
  initialStyle,
  sampleProduct,
  initialLayout,
  initialSectionOrder,
  initialHiddenSections,
}: {
  storeId: string;
  storeName: string;
  storeSlug: string;
  initialVersion: string;
  initialLogoUrl: string | null;
  initialBannerUrls: string[];
  bannerLimit: 1 | 3;
  initialTheme: StoreThemePreset;
  /** stores.brand_color; undefined when the column could not be loaded (the picker is then hidden). */
  initialBrandColor: string | null | undefined;
  initialStyle: StorefrontStyle | null;
  sampleProduct: { name: string; price_vnd: number; image_url: string | null } | null;
  initialLayout: StorefrontLayoutPreset;
  initialSectionOrder: StorefrontSection[];
  initialHiddenSections: StorefrontSection[];
}) {
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl ?? "");
  const [bannerUrls, setBannerUrls] = useState(() => Array.from({ length: bannerLimit }, (_, index) => initialBannerUrls[index] ?? ""));
  const [theme, setTheme] = useState<StoreThemePreset>(initialTheme);
  // A free colour replaces the preset's colours; picking a preset clears it.
  const [brandColor, setBrandColor] = useState<string | null>(normalizeBrandColor(initialBrandColor));
  const [hexDraft, setHexDraft] = useState(brandColor ?? "");
  const customColorEnabled = initialBrandColor !== undefined;
  const presetColor = storeThemes.find((option) => option.id === theme)?.color ?? "#156fec";
  const pickColor = (value: string) => {
    const hex = normalizeBrandColor(value);
    if (!hex) return;
    setBrandColor(hex);
    setHexDraft(hex);
  };
  const [style, setStyle] = useState(initialStyle);
  const [layout, setLayout] = useState<StorefrontLayoutPreset>(initialLayout);
  const [sectionOrder, setSectionOrder] = useState<StorefrontSection[]>(initialSectionOrder);
  const [hiddenSections, setHiddenSections] = useState<StorefrontSection[]>(initialHiddenSections);
  const [uploadingImages, setUploadingImages] = useState<Record<string, boolean>>({});
  const uploading = Object.values(uploadingImages).some(Boolean);
  const onUploadingChange = (kind: string, value: boolean) => {
    setUploadingImages((current) => ({ ...current, [kind]: value }));
  };

  function moveSection(section: StorefrontSection, direction: -1 | 1) {
    setSectionOrder((current) => {
      const index = current.indexOf(section);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
      return reordered;
    });
  }

  function toggleSection(section: StorefrontSection) {
    if (section === "menu") return;
    setHiddenSections((current) => current.includes(section)
      ? current.filter((item) => item !== section)
      : [...current, section]);
  }

  return (
    <form className="appearance-layout" action={saveStoreAppearance} onSubmit={(event) => {
      if (uploading) event.preventDefault();
    }}>
      <input type="hidden" name="logo_url" value={logoUrl} />
      <input type="hidden" name="appearance_version" value={initialVersion} />
      <input type="hidden" name="banner_url" value={bannerUrls.find(Boolean) ?? ""} />
      {bannerLimit === 3 && <input type="hidden" name="banner_slideshow" value="true" />}
      {bannerLimit === 3 && bannerUrls.filter(Boolean).map((url, index) => <input type="hidden" name="banner_urls" key={index} value={url} />)}
      <input type="hidden" name="theme_preset" value={theme} />
      {customColorEnabled && <input type="hidden" name="brand_color" value={brandColor ?? ""} />}
      {style && <input type="hidden" name="storefront_style" value={style} />}
      <input type="hidden" name="storefront_layout" value={layout} />
      {sectionOrder.map((section) => <input key={section} type="hidden" name="storefront_section_order" value={section} />)}
      {hiddenSections.map((section) => <input key={section} type="hidden" name="storefront_hidden_sections" value={section} />)}

      <div className="appearance-controls">
        <section className="dashboard-card appearance-card">
          <div className="dashboard-card-heading">
            <div><h2>Mẫu giao diện</h2></div>
            <p>Chọn cách trình bày trang bán hàng. Xem trước rồi bấm Lưu giao diện.</p>
          </div>
          {style === null ? <p className="dashboard-help">Mẫu giao diện sẽ xuất hiện sau khi cập nhật cơ sở dữ liệu.</p> : (
            <fieldset className="appearance-style-options" aria-label="Mẫu giao diện">
              {selectableStorefrontStyles.map((option) => (
                <label key={option.id} className="appearance-style-option">
                  <input type="radio" name="style_choice" checked={style === option.id} onChange={() => setStyle(option.id)} />
                  <span><strong>{option.label}</strong><small>{option.description}</small></span>
                </label>
              ))}
            </fieldset>
          )}
        </section>
        <section className="dashboard-card appearance-card">
          <div className="dashboard-card-heading">
            <div><span className="card-number">01</span><h2>Ảnh thương hiệu</h2></div>
            <p>Logo và ảnh bìa sẽ xuất hiện trên trang bán hàng của bạn.</p>
          </div>
          <div className="appearance-images">
            <AppearanceImageField storeId={storeId} kind="logo" label="Logo cửa hàng" hint="Logo sẽ thay cho tên quán ở đầu trang, nên dùng ảnh có sẵn tên quán. Ảnh nền trong suốt (PNG) sẽ đẹp nhất." value={logoUrl} savedUrls={initialLogoUrl ? [initialLogoUrl] : []} onChange={setLogoUrl} onUploadingChange={(value) => onUploadingChange("logo", value)} />
            <div className="appearance-banner-images" id="banner-settings">
              <div className="appearance-image-copy">
                <b>Banner cửa hàng · {bannerUrls.filter(Boolean).length}/{bannerLimit} ảnh</b>
                <span>Ảnh ngang 1600 × 800 px. Nhiều ảnh sẽ tự chuyển slide mỗi 5 giây.</span>
              </div>
              {bannerLimit === 1 && <p className="dashboard-help" role="status">Chạy migration 202611180001_store_banner_slideshow.sql để tải tối đa 3 ảnh.</p>}
              {bannerUrls.map((url, index) => (
                <AppearanceImageField
                  key={index}
                  storeId={storeId}
                  kind="banner"
                  label={`Banner ${index + 1}`}
                  hint={index === 0 ? "Ảnh đầu tiên trong slideshow." : "Ảnh tiếp theo trong slideshow."}
                  value={url}
                  savedUrls={initialBannerUrls}
                  onChange={(nextUrl) => setBannerUrls((current) => current.map((item, position) => position === index ? nextUrl : item))}
                  onUploadingChange={(value) => onUploadingChange(`banner-${index}`, value)}
                />
              ))}
            </div>
          </div>
          <p className="dashboard-help">Dùng ảnh JPG, PNG hoặc WebP (tối đa 20 MB); ảnh được tự động thu nhỏ và nén trước khi lưu vào kho của cửa hàng.</p>
        </section>

        <section className="dashboard-card appearance-card">
          <div className="dashboard-card-heading">
            <div><span className="card-number">02</span><h2>Màu thương hiệu</h2></div>
            <p>Chọn một màu gợi ý hoặc tự chọn màu bất kỳ cho tiêu đề, nút đặt hàng và các điểm nhấn.</p>
          </div>
          <div className="appearance-theme-options" role="group" aria-label="Chọn màu giao diện">
            {storeThemes.map((option) => (
              <button
                aria-pressed={!brandColor && theme === option.id}
                className={`appearance-theme-option${!brandColor && theme === option.id ? " selected" : ""}`}
                key={option.id}
                onClick={() => { setTheme(option.id); setBrandColor(null); setHexDraft(""); }}
                type="button"
              >
                <span className="appearance-theme-swatch" style={{ backgroundColor: option.color }} />
                <span><b>{option.label}</b><small>{option.description}</small></span>
                {!brandColor && theme === option.id && <span className="appearance-theme-check" aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
          {customColorEnabled && (
            <div className={`appearance-custom-color${brandColor ? " selected" : ""}`}>
              <label className="appearance-custom-color-picker">
                <input type="color" value={brandColor ?? presetColor} onChange={(event) => pickColor(event.target.value)} aria-label="Chọn màu tùy chỉnh" />
                <span><b>Màu tùy chỉnh</b><small>{brandColor ? "Đang dùng màu bạn chọn" : "Bấm vào ô màu để chọn màu bất kỳ"}</small></span>
              </label>
              <label className="appearance-custom-color-hex">
                <span>Mã màu</span>
                <input value={hexDraft} placeholder={presetColor} maxLength={7} spellCheck={false}
                  onChange={(event) => { setHexDraft(event.target.value); const hex = normalizeBrandColor(event.target.value); if (hex) setBrandColor(hex); }} />
              </label>
              {brandColor && <button type="button" className="appearance-custom-color-reset" onClick={() => { setBrandColor(null); setHexDraft(""); }}>Dùng màu gợi ý</button>}
              {brandColor && whiteTextContrast(brandColor) < 4.5 && (
                <p className="appearance-custom-color-warning" role="status">Màu này khá sáng: chữ trắng trên nút đặt hàng có thể khó đọc. Bạn nên chọn màu đậm hơn một chút.</p>
              )}
            </div>
          )}
        </section>
        <section className="dashboard-card appearance-card appearance-layout-card">
          <div className="dashboard-card-heading">
            <div><span className="card-number">03</span><h2>Bố cục trang</h2></div>
            <p>Chọn mẫu làm nền, sau đó đổi thứ tự hoặc ẩn các phần bạn chưa cần.</p>
          </div>
          <div className="appearance-layout-presets" role="group" aria-label="Chọn mẫu bố cục">
            {layoutPresets.map((preset) => (
              <button
                aria-pressed={layout === preset.id}
                className={`appearance-layout-preset${layout === preset.id ? " selected" : ""}`}
                key={preset.id}
                onClick={() => {
                  setLayout(preset.id);
                  setSectionOrder([...preset.sectionOrder]);
                }}
                type="button"
              >
                <span className={`appearance-layout-mini appearance-layout-mini-${preset.id}`} aria-hidden="true">
                  {preset.sectionOrder.map((section) => <i key={section} className={`mini-section mini-section-${section}`} />)}
                </span>
                <span className="appearance-layout-preset-copy"><b>{preset.label}</b><small>{preset.description}</small></span>
                {layout === preset.id && <span className="appearance-theme-check" aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
          <div className="appearance-section-list" aria-label="Sắp xếp và ẩn hiện các phần">
            {sectionOrder.map((section, index) => {
              const details = storefrontSections.find((item) => item.id === section)!;
              const isHidden = hiddenSections.includes(section);
              return (
                <div className={`appearance-section-row${isHidden ? " is-hidden" : ""}`} key={section}>
                  <span className="appearance-section-position">{index + 1}</span>
                  <span className="appearance-section-copy"><b>{details.label}</b><small>{details.description}</small></span>
                  {details.required
                    ? <span className="appearance-section-required">Luôn hiển thị</span>
                    : <button className="appearance-section-visibility" type="button" aria-pressed={!isHidden} onClick={() => toggleSection(section)}>{isHidden ? "Hiện" : "Ẩn"}</button>}
                  <div className="appearance-section-move">
                    <button type="button" aria-label={`Đưa ${details.label} lên`} disabled={index === 0} onClick={() => moveSection(section, -1)}>↑</button>
                    <button type="button" aria-label={`Đưa ${details.label} xuống`} disabled={index === sectionOrder.length - 1} onClick={() => moveSection(section, 1)}>↓</button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="dashboard-help">Danh sách sản phẩm luôn hiển thị để khách có thể chọn và đặt hàng.</p>
        </section>
        <AppearanceSaveButton uploading={uploading} />
        {uploading && <p className="dashboard-help appearance-upload-warning">Đợi ảnh tải xong trước khi lưu thay đổi.</p>}
      </div>

      <aside className="appearance-preview-panel" aria-label="Xem trước giao diện cửa hàng">
        <div className="appearance-preview-heading"><span>BẢN XEM TRƯỚC</span><small>Thay đổi hiển thị sau khi lưu</small></div>
        <div className="appearance-preview" data-theme={theme} data-layout={layout} data-style={style ?? "original"} style={brandColorStyle(brandColor)}>
          {/* A small copy of the storefront (header, hero, menu, reviews, about) in the chosen colours. */}
          <div className="apv">
            <div className="apv-header">
              {logoUrl
                ? <Image className="apv-logo-full" src={logoUrl} alt="" width={110} height={24} unoptimized />
                : <><span className="apv-logo">{storeName.trim().charAt(0).toUpperCase()}</span><b>{storeName}</b></>}
              <span className="apv-nav" aria-hidden="true"><i className="is-active" /><i /><i /></span>
              <span className="apv-cart" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 7H6" /><circle cx="9" cy="19" r="1.4" /><circle cx="17" cy="19" r="1.4" /></svg></span>
            </div>
            {sectionOrder.filter((section) => !hiddenSections.includes(section)).map((section) => (
              <div className={`apv-section apv-${section}`} key={section}>
                {section === "hero" && <>
                  <div className="apv-hero-copy">
                    <span className="apv-open"><i />Đang nhận đơn</span>
                    <strong>{storeName}</strong>
                    <small>Chọn món yêu thích, quán giao tận nơi cho bạn.</small>
                    <span className="apv-button">Đặt món ngay →</span>
                  </div>
                  <span className="apv-hero-image">{bannerUrls.find(Boolean) ? <Image src={bannerUrls.find(Boolean)!} alt="" width={120} height={120} unoptimized /> : <em>Ảnh bìa</em>}</span>
                </>}
                {section === "menu" && <>
                  <div className="apv-title"><b>Thực đơn</b><span>Xem tất cả →</span></div>
                  <div className="apv-products">
                    {[0, 1].map((index) => {
                      const product = index === 0 ? sampleProduct : null;
                      return <div className={`apv-product${product ? "" : " is-placeholder"}`} key={index}>
                        <span className="apv-product-image">{product?.image_url ? <Image src={product.image_url} alt="" width={90} height={68} unoptimized /> : null}</span>
                        <b>{product?.name ?? (index === 0 ? "Món của bạn" : "Món khác")}</b>
                        <span className="apv-product-foot"><strong>{product ? `${Number(product.price_vnd).toLocaleString("vi-VN")}₫` : "—"}</strong><i>+</i></span>
                      </div>;
                    })}
                  </div>
                </>}
                {section === "reviews" && <>
                  <div className="apv-title"><b>Khách nói gì</b></div>
                  <div className="apv-review"><span>★★★★★</span><small>Đánh giá của khách hiển thị ở đây.</small></div>
                </>}
                {section === "story" && <>
                  <div className="apv-title"><b>Về quán</b></div>
                  <small className="apv-story">{storeName} · Khám phá món ăn và đặt trực tiếp với quán.</small>
                </>}
              </div>
            ))}
          </div>
        </div>
        <a className="appearance-open-store" href={storeHref(storeSlug)} target="_blank" rel="noreferrer">Mở website cửa hàng ↗</a>
      </aside>
    </form>
  );
}

function AppearanceSaveButton({ uploading }: { uploading: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="primary-button dashboard-submit appearance-save-button" type="submit" disabled={uploading || pending}>
      {uploading ? "Đang tải ảnh..." : pending ? "Đang lưu..." : "Lưu giao diện"}<span aria-hidden="true">→</span>
    </button>
  );
}
