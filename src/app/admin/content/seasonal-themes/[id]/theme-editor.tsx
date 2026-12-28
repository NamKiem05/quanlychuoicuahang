"use client";

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync, useFormStatus } from "react-dom";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { ImageField, type ImageFieldHandle } from "@/components/ui/image-field";
import {
  contrastRatio, seasonalAudiences, seasonalColorKeys, seasonalColorLabels, seasonalEffectKeys, seasonalEffectLabels, seasonalImageKeys,
  seasonalImageLabels, seasonalIntensityLabels, seasonalKinds, seasonalPresets, sectionImageKey, sectionSlotOf, toVietnamInput,
  type SeasonalColorKey, type SeasonalSection, type SeasonalConfig, type SeasonalImageKey, type SeasonalIntensity, type SeasonalKind, type SeasonalThemeRow,
} from "@/lib/seasonal-themes";
import { saveSeasonalTheme, uploadSeasonalImage } from "../actions";
import { messages } from "../messages";
import SeasonalPreview, { type PreviewImages } from "../seasonal-preview";
import AppPreview from "./app-preview";

const HEX = /^#[0-9a-f]{6}$/i;
type Effects = NonNullable<SeasonalConfig["effects"]>;

/** The "Hình ảnh" card keeps the two pictures about the theme itself; everything the app draws is under "Trang trí app". */
const BASIC_IMAGES: SeasonalImageKey[] = ["thumbnail", "illustration"];
/** App pictures, grouped by where they show, each with a one-line summary for its collapsed row. */
const DECOR_GROUPS: { title: string; items: [SeasonalImageKey, string][] }[] = [
  { title: "Đầu trang", items: [
    ["scene", "Nền phía sau địa chỉ và ô tìm kiếm"],
    ["banner", "Ảnh ngang cạnh lời chào sự kiện"],
    ["decoration", "Hình nhỏ ở góc phải đầu trang"],
    ["logo", "Thay logo trong thời gian sự kiện"],
    ["icon", "Biểu tượng nhỏ cạnh lời chào"],
  ] },
  { title: "Nền trang và khung mục", items: [
    ["background", "Phủ cả trang chủ, đứng yên khi cuộn"],
    ["box_background", "Nền chung cho mọi khung mục"],
    ["corner_left", "Ảnh nhỏ ở góc trên bên trái mọi khung"],
    ["corner_right", "Ảnh nhỏ ở góc trên bên phải mọi khung"],
  ] },
  { title: "Tiêu đề mục", items: [
    ["section_badge", "Gắn ở góc tiêu đề mỗi mục"],
    ["section_badge_2", "Không bắt buộc, các mục dùng lần lượt"],
    ["section_badge_3", "Không bắt buộc"],
    ["edge", "Dải phủ lên mép trên tiêu đề mục"],
  ] },
  { title: "Điểm nhấn khác", items: [
    ["divider", "Hiện một lần giữa trang chủ"],
  ] },
  { title: "Thanh menu dưới cùng", items: [
    ["tabbar_background", "Ảnh phủ cả thanh menu"],
    ["tabbar", "Dải nằm trên mép thanh menu (trang chủ)"],
    ["tab_home", "Thay biểu tượng tab Trang chủ"],
    ["tab_favorites", "Thay biểu tượng tab Yêu thích"],
    ["tab_orders", "Thay biểu tượng tab Đơn hàng"],
    ["tab_notifications", "Thay biểu tượng tab Thông báo"],
    ["tab_account", "Thay biểu tượng tab Tài khoản"],
  ] },
];

function ColorInput({ name, label, hint, value, fallback, onChange }: {
  name: string; label: string; hint: string; value: string; fallback: string; onChange: (value: string) => void;
}) {
  const valid = HEX.test(value);
  return <div className="st-color">
    <label className="st-swatch" style={{ background: valid ? value : fallback }} data-default={valid ? undefined : true} title="Chọn màu">
      <input type="color" aria-label={`${label}: chọn màu`} value={(valid ? value : fallback).toLowerCase()} onChange={(event) => onChange(event.target.value.toUpperCase())} />
    </label>
    <div>
      <span>{label}</span>
      <input className="ui-input" name={name} value={value} maxLength={7} spellCheck={false} placeholder={fallback} aria-label={`${label}: mã màu`}
        aria-invalid={value !== "" && !valid ? true : undefined}
        onChange={(event) => { const raw = event.target.value.trim().toUpperCase(); onChange(raw && !raw.startsWith("#") ? `#${raw}` : raw); }} />
      <small>{value !== "" && !valid ? "Nhập dạng #RRGGBB." : hint}</small>
    </div>
  </div>;
}

/** Save buttons: off while pictures go up and while the save runs. */
function SaveButtons({ busy, onReset }: { busy: boolean; onReset: () => void }) {
  const { pending } = useFormStatus();
  return <div className="st-bar-actions">
    <button type="reset" className="ui-btn ui-btn-ghost" disabled={busy || pending} onClick={onReset}>Hoàn tác thay đổi</button>
    <button type="submit" name="intent" value="save" className="ui-btn" disabled={busy || pending}>Lưu nháp</button>
    <button type="submit" name="intent" value="publish" className="ui-btn ui-btn-primary" disabled={busy || pending}>Xuất bản</button>
  </div>;
}

export default function ThemeEditor({ theme, imageUrls, sections, sectionUrls }: {
  theme: SeasonalThemeRow;
  imageUrls: Partial<Record<SeasonalImageKey, string | null>>;
  sections: SeasonalSection[];
  sectionUrls: Record<string, string | null>;
}) {
  const [kind, setKind] = useState<SeasonalKind>(theme.kind);
  const [activation, setActivation] = useState(theme.activation);
  const [colors, setColors] = useState<Record<SeasonalColorKey, string>>(() =>
    Object.fromEntries(seasonalColorKeys.map((key) => [key, theme.draft.colors?.[key] ?? ""])) as Record<SeasonalColorKey, string>);
  const [effects, setEffects] = useState<Effects>(theme.draft.effects ?? {});
  const [titleColors, setTitleColors] = useState<Record<string, string>>(theme.draft.section_title_colors ?? {});
  const [textColors, setTextColors] = useState<Record<string, string>>(theme.draft.section_text_colors ?? {});
  const [priceColors, setPriceColors] = useState<Record<string, string>>(theme.draft.section_price_colors ?? {});
  const [greeting, setGreeting] = useState(theme.draft.greeting ?? "");
  const [images, setImages] = useState<PreviewImages>(imageUrls);
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const [resetKey, setResetKey] = useState(0);
  // One row open at a time across both lists: "img:<key>" or "sec:<code>".
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [sectionPics, setSectionPics] = useState<Record<string, string | null>>(sectionUrls);
  // Pictures sent ahead of the save (key, or box-<section code> → storage path), and the upload in progress.
  const [uploaded, setUploaded] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadProblem, setUploadProblem] = useState<string | null>(null);
  const resubmitting = useRef(false);

  // One stable handler per picture so the image fields do not re-run their effect each render.
  const imageHandlers = useMemo(() => Object.fromEntries(seasonalImageKeys.map((key) =>
    [key, (src: string | null) => setImages((current) => current[key] === src ? current : { ...current, [key]: src })])) as Record<SeasonalImageKey, (src: string | null) => void>, []);

  // Keyed by form key (box-<code>, cornerl-<code>, cornerr-<code>), like sectionUrls.
  // Pictures marked "remove on save", and a handle on each field so a collapsed row can remove or restore it.
  const [removing, setRemoving] = useState<Record<string, boolean>>({});
  const fieldHandles = useRef<Record<string, ImageFieldHandle | null>>({});
  const removeHandlers = useMemo(() => Object.fromEntries([...seasonalImageKeys, ...Object.keys(sectionUrls)].map((key) =>
    [key, (removed: boolean) => setRemoving((current) => Boolean(current[key]) === removed ? current : { ...current, [key]: removed })])) as Record<string, (removed: boolean) => void>, [sectionUrls]);
  const handleOf = (key: string) => (field: ImageFieldHandle | null) => { fieldHandles.current[key] = field; };
  const sectionHandlers = useMemo(() => Object.fromEntries(Object.keys(sectionUrls).map((key) =>
    [key, (src: string | null) => setSectionPics((current) => current[key] === src ? current : { ...current, [key]: src })])) as Record<string, (src: string | null) => void>, [sectionUrls]);

  const config: SeasonalConfig = {
    colors: Object.fromEntries(Object.entries(colors).filter(([, value]) => HEX.test(value))),
    section_title_colors: Object.fromEntries(Object.entries(titleColors).filter(([, value]) => HEX.test(value))),
    section_text_colors: Object.fromEntries(Object.entries(textColors).filter(([, value]) => HEX.test(value))),
    section_price_colors: Object.fromEntries(Object.entries(priceColors).filter(([, value]) => HEX.test(value))),
    effects,
    greeting: greeting.trim() || undefined,
  };
  const color = (key: SeasonalColorKey) => (HEX.test(colors[key]) ? colors[key] : seasonalColorLabels[key].fallback);
  const warnings = [
    contrastRatio("#FFFFFF", color("button")) < 4.5 && "Chữ trắng trên màu nút khó đọc (độ tương phản dưới 4,5:1). Hãy chọn màu nút đậm hơn.",
    contrastRatio("#FFFFFF", color("primary")) < 3 && "Chữ trắng trên màu chính khó đọc ở đầu trang. Hãy chọn màu chính đậm hơn.",
    contrastRatio(color("text"), color("background")) < 4.5 && "Màu chữ và màu nền quá gần nhau.",
    contrastRatio(color("text"), color("surface")) < 4.5 && "Màu chữ và màu thẻ quá gần nhau.",
    contrastRatio(color("price"), color("surface")) < 3 && "Màu giá khó đọc trên màu thẻ. Hãy chọn màu giá đậm hơn.",
  ].filter(Boolean) as string[];

  const restorePreset = () => {
    const preset = seasonalPresets[kind];
    setColors(Object.fromEntries(seasonalColorKeys.map((key) => [key, preset.colors?.[key] ?? ""])) as Record<SeasonalColorKey, string>);
    setEffects(preset.effects ?? {});
    setGreeting(preset.greeting ?? "");
  };
  const setEffect = (key: keyof Effects, change: Partial<{ enabled: boolean; intensity: SeasonalIntensity }>) =>
    setEffects((current) => ({ ...current, [key]: { enabled: current[key]?.enabled ?? false, intensity: current[key]?.intensity ?? 2, ...change } }));

  // A server action takes 4.5 MB a request (next.config.ts), so new pictures go up one by one first;
  // the save then carries only their paths.
  const uploadThenSave = async (event: FormEvent<HTMLFormElement>) => {
    if (resubmitting.current) return;
    const form = event.currentTarget;
    const picked = [...form.querySelectorAll<HTMLInputElement>("input[type=file]")].filter((input) => input.files?.[0]);
    if (!picked.length) return;
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    setUploadProblem(null);
    const paths: Record<string, string> = {};
    const labelOf = (key: string) => {
      const own = sectionSlotOf(key);
      if (!own) return seasonalImageLabels[key as SeasonalImageKey]?.label ?? key;
      const title = sections.find((section) => section.code === own.code)?.title ?? own.code;
      return `${{ box: "Nền", cornerl: "Góc trái", cornerr: "Góc phải" }[own.slot]} mục ${title}`;
    };
    for (const [index, input] of picked.entries()) {
      const key = input.name.replace(/^image_/, "");
      setUploading(`Đang tải ảnh ${index + 1}/${picked.length}: ${labelOf(key)}…`);
      const data = new FormData();
      data.set("key", key);
      data.set("file", input.files![0]);
      // A thrown call never reached the action (stale page after a deploy, network): not a storage refusal.
      const result = await uploadSeasonalImage(data).catch(() => ({ problem: "unreachable" }));
      if ("problem" in result) {
        setUploading(null);
        setUploadProblem(`${labelOf(key)}: ${messages[result.problem] ?? messages.failed}`);
        return;
      }
      paths[key] = result.path;
    }
    // The paths go in the hidden fields and the buttons come back, the files leave the form, then
    // the real save (the form action shows its own pending state).
    flushSync(() => {
      setUploaded((current) => ({ ...current, ...paths }));
      setUploading(null);
    });
    for (const input of picked) input.value = "";
    resubmitting.current = true;
    try { form.requestSubmit(submitter ?? undefined); } finally { resubmitting.current = false; }
  };
  const imageField = (key: SeasonalImageKey) => <div key={key}>
    <input type="hidden" name={`current_${key}`} value={uploaded[key] ?? theme.draft.images?.[key] ?? ""} />
    <ImageField label={seasonalImageLabels[key].label} hint={seasonalImageLabels[key].hint} fileName={`image_${key}`} removeName={`remove_${key}`}
      defaultUrl={imageUrls[key] ?? null} ratio={seasonalImageLabels[key].ratio} fit={seasonalImageLabels[key].fit}
      square={seasonalImageLabels[key].ratio === "1 / 1"} onPreviewChange={imageHandlers[key]}
      handle={handleOf(key)} onRemovedChange={removeHandlers[key]} />
  </div>;
  /** removable: the field key whose own picture the row's "Xóa" removes (shown only while it has one). */
  const row = ({ id, picture, fit = "cover", shared, title, summary, children, removable, removableName }: {
    id: string; picture: string | null; fit?: "cover" | "contain"; shared?: boolean; title: ReactNode; summary: ReactNode; children: ReactNode;
    removable?: { key: string; has: boolean }; removableName?: string;
  }) => {
    const open = openItem === id;
    const panel = `st-row-${id.replace(":", "-")}`;
    const marked = removable ? Boolean(removing[removable.key]) : false;
    return <div key={id} className="st-section" data-open={open || undefined}>
      <div className="st-section-bar">
        <button type="button" className="st-section-head" aria-expanded={open} aria-controls={panel} onClick={() => setOpenItem(open ? null : id)}>
          <span className="st-section-thumb" data-fit={fit} data-shared={shared || undefined}
            style={picture ? { backgroundImage: `url("${picture}")` } : undefined}>{picture ? null : "Trống"}</span>
          <span className="st-section-name"><strong>{title}</strong><span>{marked ? <b className="st-removing">Sẽ gỡ khi lưu</b> : summary}</span></span>
        </button>
        {removable && marked
          ? <button type="button" className="ui-btn ui-btn-sm" onClick={() => fieldHandles.current[removable.key]?.undo()}>Hoàn tác</button>
          : removable?.has
            ? <button type="button" className="ui-btn ui-btn-sm ui-btn-danger-quiet" aria-label={`Xóa ${removableName ?? "ảnh"}`}
              onClick={() => fieldHandles.current[removable.key]?.remove()}>Xóa</button>
            : null}
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm st-section-toggle" aria-expanded={open} aria-controls={panel} tabIndex={-1}
          onClick={() => setOpenItem(open ? null : id)}>{open ? "Thu gọn" : "Chỉnh sửa"}<SidebarIcon name="chevronDown" /></button>
      </div>
      {/* Hidden, not unmounted: a closed row's picked file and colour still go with the form. */}
      <div id={panel} className="st-section-body" hidden={!open}>{children}</div>
    </div>;
  };
  const decorRow = ([key, summary]: [SeasonalImageKey, string]) => {
    const label = seasonalImageLabels[key];
    const picture = images[key] ?? null;
    return row({ id: `img:${key}`, picture, fit: label.fit, title: label.label,
      removable: { key, has: Boolean(picture) }, removableName: label.label,
      summary: <>{picture ? <b className="st-set">Đã có ảnh</b> : "Chưa có ảnh"}{". "}{summary}</>,
      children: imageField(key) });
  };
  const sectionField = (section: SeasonalSection) => {
    const key = sectionImageKey(section.code);
    const own = sectionPics[key];
    const picture = own ?? images.box_background ?? null;
    const ownColor = HEX.test(titleColors[section.code] ?? "") ? titleColors[section.code] : null;
    const color = ownColor ?? (HEX.test(colors.section_title) ? colors.section_title : null);
    const ownInk = [textColors[section.code], priceColors[section.code]].filter((value) => HEX.test(value ?? "")).length;
    const corners = (["cornerl", "cornerr"] as const).filter((slot) => sectionPics[sectionImageKey(section.code, slot)]).length;
    const sharedCorners = Boolean(images.corner_left || images.corner_right);
    const cornerField = (slot: "cornerl" | "cornerr") => {
      const field = sectionImageKey(section.code, slot);
      const draft = theme.draft[slot === "cornerl" ? "section_corner_left" : "section_corner_right"];
      return <div key={field}>
        <input type="hidden" name={`current_${field}`} value={uploaded[field] ?? draft?.[section.code] ?? ""} />
        <ImageField label={slot === "cornerl" ? "Ảnh góc trái" : "Ảnh góc phải"} hint="Trống: dùng ảnh góc chung" fileName={`image_${field}`}
          removeName={`remove_${field}`} defaultUrl={sectionUrls[field] ?? null} ratio="1 / 1" fit="contain" square onPreviewChange={sectionHandlers[field]}
          handle={handleOf(field)} onRemovedChange={removeHandlers[field]} />
      </div>;
    };
    return row({ id: `sec:${section.code}`, picture, shared: !own && Boolean(picture),
      removable: { key, has: Boolean(own) }, removableName: `ảnh nền ${section.title}`,
      title: <>{section.title}{section.active ? null : <small> (đang tắt)</small>}</>,
      summary: <>{own ? <b className="st-set">Ảnh riêng</b> : picture ? "Dùng ảnh chung" : "Chưa có ảnh"}{". "}
        {corners ? <b className="st-set">{corners} ảnh góc riêng</b> : sharedCorners ? "Góc chung" : "Không có ảnh góc"}{". "}
        {color ? <><i className="st-section-dot" style={{ background: color }} />{color.toUpperCase()}{ownColor ? "" : " (chung)"}</> : "Chữ tối trên nhãn trắng"}
        {ownInk ? <>{". "}<b className="st-set">Màu chữ/giá riêng</b></> : null}</>,
      children: <>
        <input type="hidden" name={`current_${key}`} value={uploaded[key] ?? theme.draft.section_images?.[section.code] ?? ""} />
        <ImageField label="Ảnh nền khung" hint="Ảnh ngang 2:1, vd 1200×600, nên nhạt" fileName={`image_${key}`} removeName={`remove_${key}`}
          defaultUrl={sectionUrls[key] ?? null} ratio="2 / 1" fit="cover" onPreviewChange={sectionHandlers[key]}
          handle={handleOf(key)} onRemovedChange={removeHandlers[key]} />
        <ColorInput name={`section_color_${section.code}`} label="Màu chữ tiêu đề" hint="Trống: dùng Màu chữ tiêu đề mục chung"
          fallback={HEX.test(colors.section_title) ? colors.section_title : seasonalColorLabels.section_title.fallback}
          value={titleColors[section.code] ?? ""} onChange={(value) => setTitleColors((current) => ({ ...current, [section.code]: value }))} />
        <div className="st-section-colors">
          <ColorInput name={`section_text_${section.code}`} label="Màu chữ" hint="Tên món, tên quán, danh mục. Trống: dùng Màu chữ chung"
            fallback={HEX.test(colors.text) ? colors.text : seasonalColorLabels.text.fallback} value={textColors[section.code] ?? ""}
            onChange={(value) => setTextColors((current) => ({ ...current, [section.code]: value }))} />
          <ColorInput name={`section_price_${section.code}`} label="Màu giá" hint="Giá món. Trống: dùng Màu giá chung"
            fallback={HEX.test(colors.price) ? colors.price : seasonalColorLabels.price.fallback} value={priceColors[section.code] ?? ""}
            onChange={(value) => setPriceColors((current) => ({ ...current, [section.code]: value }))} />
        </div>
        <div className="st-corners">{cornerField("cornerl")}{cornerField("cornerr")}</div>
      </> });
  };

  /** Back to the saved draft: the form resets the plain fields, this resets the rest. */
  const resetToDraft = () => {
    setKind(theme.kind);
    setActivation(theme.activation);
    setColors(Object.fromEntries(seasonalColorKeys.map((key) => [key, theme.draft.colors?.[key] ?? ""])) as Record<SeasonalColorKey, string>);
    setEffects(theme.draft.effects ?? {});
    setTitleColors(theme.draft.section_title_colors ?? {});
    setTextColors(theme.draft.section_text_colors ?? {});
    setPriceColors(theme.draft.section_price_colors ?? {});
    setGreeting(theme.draft.greeting ?? "");
    setImages(imageUrls);
    setUploaded({});
    setUploadProblem(null);
    setResetKey((value) => value + 1);
  };

  return <form className="st-editor" action={saveSeasonalTheme} onSubmit={uploadThenSave}>
    <input type="hidden" name="id" value={theme.id} />
    <div className="st-bar">
      <span role="status">{uploading ?? "Khách chỉ thấy bản đã xuất bản. Lưu nháp không làm thay đổi app."}</span>
      <SaveButtons busy={Boolean(uploading)} onReset={resetToDraft} />
      {uploadProblem ? <p className="ui-alert ui-alert-danger" role="alert">{uploadProblem}</p> : null}
    </div>
    <div className="st-settings">
      <section className="ui-card" aria-labelledby="st-info">
        <header className="ui-card-head"><h2 id="st-info">Thông tin</h2></header>
        <div className="ui-form-grid">
          <label className="ui-field">Tên chủ đề<input className="ui-input" name="name" required maxLength={80} defaultValue={theme.name} /></label>
          <label className="ui-field">Mã chủ đề<input className="ui-input" name="code" required maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={theme.code} title="Chữ thường, số và dấu gạch ngang" /></label>
        </div>
        <div className="ui-form-grid">
          <label className="ui-field">Loại chủ đề<select className="ui-select" name="kind" value={kind} onChange={(event) => setKind(event.target.value as SeasonalKind)}>
            {Object.entries(seasonalKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="ui-field">Áp dụng cho<select className="ui-select" name="audience" defaultValue={theme.audience}>
            {Object.entries(seasonalAudiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
      </section>

      <section className="ui-card" aria-labelledby="st-schedule">
        <header className="ui-card-head"><h2 id="st-schedule">Lịch kích hoạt</h2></header>
        <div className="st-choices" role="radiogroup" aria-label="Cách kích hoạt">
          <label><input type="radio" name="activation" value="auto" checked={activation === "auto"} onChange={() => setActivation("auto")} /><span><b>Tự động theo lịch</b>Tự bật lúc bắt đầu và tự tắt lúc kết thúc.</span></label>
          <label><input type="radio" name="activation" value="manual" checked={activation === "manual"} onChange={() => setActivation("manual")} /><span><b>Bật/tắt thủ công</b>Chạy khi bạn bấm Kích hoạt ở danh sách, tới khi bấm Tắt.</span></label>
        </div>
        <div className="ui-form-grid" hidden={activation !== "auto"}>
          <label className="ui-field">Bắt đầu<input className="ui-input" type="datetime-local" name="starts_at" defaultValue={toVietnamInput(theme.starts_at)} /></label>
          <label className="ui-field">Kết thúc<input className="ui-input" type="datetime-local" name="ends_at" defaultValue={toVietnamInput(theme.ends_at)} /></label>
        </div>
        <div className="ui-form-grid">
          <label className="ui-field">Độ ưu tiên (0–100)<input className="ui-input" type="number" name="priority" min={0} max={100} required defaultValue={theme.priority} /></label>
          <label className="ui-field">Múi giờ<input className="ui-input" value="Giờ Việt Nam (Asia/Ho_Chi_Minh)" readOnly /></label>
        </div>
        <p className="ui-note">Khi nhiều chủ đề chạy cùng lúc cho cùng đối tượng: độ ưu tiên cao hơn được hiện; bằng nhau thì chủ đề bắt đầu muộn hơn được hiện.</p>
      </section>

      <section className="ui-card" aria-labelledby="st-colors">
        <header className="ui-card-head"><h2 id="st-colors">Màu sắc</h2>
          <button type="button" className="ui-btn ui-btn-sm" onClick={restorePreset}>Khôi phục mặc định của {seasonalKinds[kind]}</button></header>
        <p className="ui-note">Trên app GrowFood, chủ đề dùng màu chính (đầu trang chủ, thanh tab), màu phụ (chữ nhỏ trên đầu trang), màu nhấn (lời chào), màu chữ tiêu đề mục (tiêu đề trên khung có ảnh nền), màu chữ (tên món, tên quán, danh mục trong các khung ở trang chủ) và màu giá (giá món ở trang chủ). Mỗi mục còn đặt được màu chữ và màu giá riêng ở phần Hình nền riêng từng mục. Các màu còn lại dành cho website cửa hàng. Để trống thì dùng màu thường. Giỏ hàng, thanh toán và đơn hàng luôn giữ màu thường.</p>
        <div className="st-colors">{seasonalColorKeys.map((key) => <ColorInput key={key} name={`color_${key}`} label={seasonalColorLabels[key].label}
          hint={seasonalColorLabels[key].hint} fallback={seasonalColorLabels[key].fallback} value={colors[key]} onChange={(value) => setColors((current) => ({ ...current, [key]: value }))} />)}</div>
        {warnings.length ? <div className="ui-alert ui-alert-warning" role="status"><ul className="st-warnings">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div> : null}
      </section>

      <section className="ui-card" aria-labelledby="st-images">
        <header className="ui-card-head"><h2 id="st-images">Hình ảnh</h2></header>
        <p className="ui-note">PNG, JPG hoặc WebP, tối đa 3 MB mỗi ảnh. Ảnh được tự thu nhỏ và nén (WebP) cho vừa điện thoại khi bấm Lưu nháp hoặc Xuất bản.</p>
        <div className="st-images st-images-basic" key={resetKey}>{BASIC_IMAGES.map(imageField)}</div>
      </section>

      <section className="ui-card" aria-labelledby="st-decor">
        <header className="ui-card-head"><h2 id="st-decor">Trang trí app</h2></header>
        <p className="ui-note">Bấm vào một ảnh để tải lên hoặc đổi. Ô nào trống thì phần đó giữ giao diện thường. Cách đơn giản nhất là chỉ đặt &quot;Hình nền khung mục&quot;. Có huy hiệu thì tiêu đề các mục chuyển thành dải màu chính. Nên dùng PNG hoặc WebP nền trong suốt, nhẹ (dưới 500 KB).</p>
        <div className="st-groups" key={resetKey}>{DECOR_GROUPS.map((group) => {
          const done = group.items.filter(([key]) => images[key]).length;
          return <div key={group.title} className="st-group">
            <h3>{group.title}<span>{done}/{group.items.length} ảnh</span></h3>
            <div className="st-sections">{group.items.map(decorRow)}</div>
          </div>;
        })}</div>
      </section>

      <section className="ui-card" aria-labelledby="st-sections">
        <header className="ui-card-head"><h2 id="st-sections">Hình nền riêng từng mục</h2></header>
        <p className="ui-note">Bấm vào một mục để đổi ảnh nền, 2 ảnh góc trên, màu chữ tiêu đề, màu chữ và màu giá của khung đó. Mục nào để trống thì dùng &quot;Hình nền khung mục&quot; ở trên; cả hai trống thì giữ nền thường. Màu chữ tiêu đề: để trống thì dùng &quot;Màu chữ tiêu đề mục&quot; ở phần Màu sắc; cả hai trống thì tiêu đề là chữ tối trên nhãn trắng mờ. Chỉ liệt kê các mục có khung: danh mục, khung món, khung quán.</p>
        {sections.length
          ? <div className="st-sections" key={resetKey}>{sections.map(sectionField)}</div>
          : <p className="ui-note">Trang chủ chưa có mục nào có khung.</p>}
      </section>

      <section className="ui-card" aria-labelledby="st-effects">
        <header className="ui-card-head"><h2 id="st-effects">Hiệu ứng</h2></header>
        <p className="ui-note">Hiệu ứng chạy khoảng 12 giây khi mở trang rồi dừng, và tự tắt trên máy bật chế độ giảm chuyển động.</p>
        <div className="st-effects">{seasonalEffectKeys.map((key) => {
          const effect = effects[key];
          return <div key={key} className="st-effect" data-on={effect?.enabled || undefined}>
            <label className="al-check"><input type="checkbox" name={`effect_${key}`} checked={effect?.enabled ?? false} onChange={(event) => setEffect(key, { enabled: event.target.checked })} />{seasonalEffectLabels[key]}</label>
            <label className="st-intensity">Mức độ<select className="ui-select" name={`intensity_${key}`} value={effect?.intensity ?? 2} onChange={(event) => setEffect(key, { intensity: Number(event.target.value) as SeasonalIntensity })}>
              {Object.entries(seasonalIntensityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          </div>;
        })}</div>
      </section>

      <section className="ui-card" aria-labelledby="st-greeting">
        <header className="ui-card-head"><h2 id="st-greeting">Lời chào</h2></header>
        <label className="ui-field">Dòng chữ trên đầu trang chủ<input className="ui-input" name="greeting" maxLength={60} value={greeting} placeholder="Ví dụ: Chúc mừng năm mới"
          onChange={(event) => setGreeting(event.target.value.replace(/[<>]/g, ""))} /></label>
      </section>
    </div>

    <aside className="ui-card st-preview-pane" aria-label="Xem trước">
      <div className="st-preview-bar">
        <h2>Xem trước</h2>
        <div className="ui-segmented" role="group" aria-label="Thiết bị">
          <button type="button" aria-pressed={device === "mobile"} onClick={() => setDevice("mobile")}>Điện thoại</button>
          <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}>Máy tính</button>
        </div>
      </div>
      <SeasonalPreview config={config} images={images} device={device} />
      <AppPreview themeId={theme.id} />
    </aside>
  </form>;
}
