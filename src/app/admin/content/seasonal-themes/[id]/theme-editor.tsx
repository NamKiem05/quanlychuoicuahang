"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ImageField } from "@/components/ui/image-field";
import {
  contrastRatio, seasonalAudiences, seasonalColorKeys, seasonalColorLabels, seasonalEffectKeys, seasonalEffectLabels, seasonalImageKeys, seasonalDecorKeys,
  seasonalImageLabels, seasonalIntensityLabels, seasonalKinds, seasonalPresets, toVietnamInput,
  type SeasonalColorKey, type SeasonalConfig, type SeasonalImageKey, type SeasonalIntensity, type SeasonalKind, type SeasonalThemeRow,
} from "@/lib/seasonal-themes";
import { saveSeasonalTheme } from "../actions";
import SeasonalPreview, { type PreviewImages } from "../seasonal-preview";

const HEX = /^#[0-9a-f]{6}$/i;
/** Pictures chosen since the last save, together; the server action takes 4.5 MB per request. */
const UPLOAD_LIMIT = 4 * 1024 * 1024;
type Effects = NonNullable<SeasonalConfig["effects"]>;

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
      <input name={name} value={value} maxLength={7} spellCheck={false} placeholder={fallback} aria-label={`${label}: mã màu`}
        aria-invalid={value !== "" && !valid ? true : undefined}
        onChange={(event) => { const raw = event.target.value.trim().toUpperCase(); onChange(raw && !raw.startsWith("#") ? `#${raw}` : raw); }} />
      <small>{value !== "" && !valid ? "Nhập dạng #RRGGBB." : hint}</small>
    </div>
  </div>;
}

export default function ThemeEditor({ theme, imageUrls }: { theme: SeasonalThemeRow; imageUrls: Partial<Record<SeasonalImageKey, string | null>> }) {
  const [kind, setKind] = useState<SeasonalKind>(theme.kind);
  const [activation, setActivation] = useState(theme.activation);
  const [colors, setColors] = useState<Record<SeasonalColorKey, string>>(() =>
    Object.fromEntries(seasonalColorKeys.map((key) => [key, theme.draft.colors?.[key] ?? ""])) as Record<SeasonalColorKey, string>);
  const [effects, setEffects] = useState<Effects>(theme.draft.effects ?? {});
  const [greeting, setGreeting] = useState(theme.draft.greeting ?? "");
  const [images, setImages] = useState<PreviewImages>(imageUrls);
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const [resetKey, setResetKey] = useState(0);
  const [tooBig, setTooBig] = useState(false);

  // One stable handler per picture so the image fields do not re-run their effect each render.
  const imageHandlers = useMemo(() => Object.fromEntries(seasonalImageKeys.map((key) =>
    [key, (src: string | null) => setImages((current) => current[key] === src ? current : { ...current, [key]: src })])) as Record<SeasonalImageKey, (src: string | null) => void>, []);

  const config: SeasonalConfig = {
    colors: Object.fromEntries(Object.entries(colors).filter(([, value]) => HEX.test(value))),
    effects,
    greeting: greeting.trim() || undefined,
  };
  const color = (key: SeasonalColorKey) => (HEX.test(colors[key]) ? colors[key] : seasonalColorLabels[key].fallback);
  const warnings = [
    contrastRatio("#FFFFFF", color("button")) < 4.5 && "Chữ trắng trên màu nút khó đọc (độ tương phản dưới 4,5:1). Hãy chọn màu nút đậm hơn.",
    contrastRatio("#FFFFFF", color("primary")) < 3 && "Chữ trắng trên màu chính khó đọc ở đầu trang. Hãy chọn màu chính đậm hơn.",
    contrastRatio(color("text"), color("background")) < 4.5 && "Màu chữ và màu nền quá gần nhau.",
    contrastRatio(color("text"), color("surface")) < 4.5 && "Màu chữ và màu thẻ quá gần nhau.",
  ].filter(Boolean) as string[];

  const restorePreset = () => {
    const preset = seasonalPresets[kind];
    setColors(Object.fromEntries(seasonalColorKeys.map((key) => [key, preset.colors?.[key] ?? ""])) as Record<SeasonalColorKey, string>);
    setEffects(preset.effects ?? {});
    setGreeting(preset.greeting ?? "");
  };
  const setEffect = (key: keyof Effects, change: Partial<{ enabled: boolean; intensity: SeasonalIntensity }>) =>
    setEffects((current) => ({ ...current, [key]: { enabled: current[key]?.enabled ?? false, intensity: current[key]?.intensity ?? 2, ...change } }));

  // A save sends the new pictures in one request, which the server caps (next.config.ts).
  const checkUploadSize = (event: FormEvent<HTMLFormElement>) => {
    const bytes = [...event.currentTarget.querySelectorAll<HTMLInputElement>("input[type=file]")]
      .reduce((sum, input) => sum + (input.files?.[0]?.size ?? 0), 0);
    setTooBig(bytes > UPLOAD_LIMIT);
    if (bytes > UPLOAD_LIMIT) event.preventDefault();
  };
  const imageField = (key: SeasonalImageKey) => <div key={key}>
    <input type="hidden" name={`current_${key}`} value={theme.draft.images?.[key] ?? ""} />
    <ImageField label={seasonalImageLabels[key].label} hint={seasonalImageLabels[key].hint} fileName={`image_${key}`} removeName={`remove_${key}`}
      defaultUrl={imageUrls[key] ?? null} ratio={seasonalImageLabels[key].ratio} fit={seasonalImageLabels[key].fit}
      square={seasonalImageLabels[key].ratio === "1 / 1"} onPreviewChange={imageHandlers[key]} />
  </div>;
  const decor = new Set<SeasonalImageKey>(seasonalDecorKeys);

  return <form className="st-editor" action={saveSeasonalTheme} onSubmit={checkUploadSize}>
    <input type="hidden" name="id" value={theme.id} />
    <div className="st-settings">
      <section className="content-card" aria-labelledby="st-info">
        <h2 id="st-info">Thông tin</h2>
        <div className="content-pair">
          <label>Tên chủ đề<input name="name" required maxLength={80} defaultValue={theme.name} /></label>
          <label>Mã chủ đề<input name="code" required maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={theme.code} title="Chữ thường, số và dấu gạch ngang" /></label>
        </div>
        <div className="content-pair">
          <label>Loại chủ đề<select name="kind" value={kind} onChange={(event) => setKind(event.target.value as SeasonalKind)}>
            {Object.entries(seasonalKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Áp dụng cho<select name="audience" defaultValue={theme.audience}>
            {Object.entries(seasonalAudiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
      </section>

      <section className="content-card" aria-labelledby="st-schedule">
        <h2 id="st-schedule">Lịch kích hoạt</h2>
        <div className="st-radios" role="radiogroup" aria-label="Cách kích hoạt">
          <label><input type="radio" name="activation" value="auto" checked={activation === "auto"} onChange={() => setActivation("auto")} />Tự động theo lịch<small>Tự bật lúc bắt đầu và tự tắt lúc kết thúc.</small></label>
          <label><input type="radio" name="activation" value="manual" checked={activation === "manual"} onChange={() => setActivation("manual")} />Bật/tắt thủ công<small>Chạy khi bạn bấm Kích hoạt ở danh sách, tới khi bấm Tắt.</small></label>
        </div>
        <div className="content-pair" hidden={activation !== "auto"}>
          <label>Bắt đầu<input type="datetime-local" name="starts_at" defaultValue={toVietnamInput(theme.starts_at)} /></label>
          <label>Kết thúc<input type="datetime-local" name="ends_at" defaultValue={toVietnamInput(theme.ends_at)} /></label>
        </div>
        <div className="content-pair">
          <label>Độ ưu tiên (0–100)<input type="number" name="priority" min={0} max={100} required defaultValue={theme.priority} /></label>
          <label>Múi giờ<input value="Giờ Việt Nam (Asia/Ho_Chi_Minh)" readOnly /></label>
        </div>
        <small className="content-meta">Khi nhiều chủ đề chạy cùng lúc cho cùng đối tượng: độ ưu tiên cao hơn được hiện; bằng nhau thì chủ đề bắt đầu muộn hơn được hiện.</small>
      </section>

      <section className="content-card" aria-labelledby="st-colors">
        <div className="content-card-heading"><h2 id="st-colors">Màu sắc</h2>
          <button type="button" className="content-secondary st-small" onClick={restorePreset}>Khôi phục mặc định của {seasonalKinds[kind]}</button></div>
        <p className="st-note">Trên app GrowFood, chủ đề dùng màu chính (đầu trang chủ, thanh tab), màu phụ (chữ nhỏ trên đầu trang) và màu nhấn (lời chào). Các màu còn lại dành cho website cửa hàng. Để trống thì dùng màu thường. Giỏ hàng, thanh toán và đơn hàng luôn giữ màu thường.</p>
        <div className="st-colors">{seasonalColorKeys.map((key) => <ColorInput key={key} name={`color_${key}`} label={seasonalColorLabels[key].label}
          hint={seasonalColorLabels[key].hint} fallback={seasonalColorLabels[key].fallback} value={colors[key]} onChange={(value) => setColors((current) => ({ ...current, [key]: value }))} />)}</div>
        {warnings.length ? <ul className="st-warnings" role="status">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
      </section>

      <section className="content-card" aria-labelledby="st-images">
        <h2 id="st-images">Hình ảnh</h2>
        <p className="st-note">PNG, JPG hoặc WebP, tối đa 3 MB mỗi ảnh. Ảnh được tải lên khi bấm Lưu nháp hoặc Xuất bản.</p>
        <div className="st-images" key={resetKey}>{seasonalImageKeys.filter((key) => !decor.has(key)).map(imageField)}</div>
      </section>

      <section className="content-card" aria-labelledby="st-decor">
        <h2 id="st-decor">Trang trí app</h2>
        <p className="st-note">Ảnh trang trí trang chủ app GrowFood: cảnh nền dưới đầu trang, huy hiệu và viền trên tiêu đề các mục, ảnh giữa trang, dải trên thanh tab. Có huy hiệu thì tiêu đề các mục chuyển thành dải màu chính. Ô nào trống thì phần đó giữ giao diện thường. Nên dùng PNG hoặc WebP nền trong suốt, nhẹ (dưới 500 KB).</p>
        <div className="st-images" key={resetKey}>{seasonalDecorKeys.map(imageField)}</div>
      </section>

      <section className="content-card" aria-labelledby="st-effects">
        <h2 id="st-effects">Hiệu ứng</h2>
        <p className="st-note">Hiệu ứng chạy khoảng 12 giây khi mở trang rồi dừng, và tự tắt trên máy bật chế độ giảm chuyển động.</p>
        <div className="st-effects">{seasonalEffectKeys.map((key) => {
          const effect = effects[key];
          return <div key={key} className="st-effect" data-on={effect?.enabled || undefined}>
            <label className="st-check"><input type="checkbox" name={`effect_${key}`} checked={effect?.enabled ?? false} onChange={(event) => setEffect(key, { enabled: event.target.checked })} />{seasonalEffectLabels[key]}</label>
            <label className="st-intensity">Mức độ<select name={`intensity_${key}`} value={effect?.intensity ?? 2} onChange={(event) => setEffect(key, { intensity: Number(event.target.value) as SeasonalIntensity })}>
              {Object.entries(seasonalIntensityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          </div>;
        })}</div>
      </section>

      <section className="content-card" aria-labelledby="st-greeting">
        <h2 id="st-greeting">Lời chào</h2>
        <label>Dòng chữ trên đầu trang chủ<input name="greeting" maxLength={60} value={greeting} placeholder="Ví dụ: Chúc mừng năm mới"
          onChange={(event) => setGreeting(event.target.value.replace(/[<>]/g, ""))} /></label>
      </section>
    </div>

    <aside className="st-preview-pane" aria-label="Xem trước">
      <div className="st-preview-bar">
        <b>Xem trước</b>
        <div className="st-device" role="group" aria-label="Thiết bị">
          <button type="button" aria-pressed={device === "mobile"} onClick={() => setDevice("mobile")}>Điện thoại</button>
          <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}>Máy tính</button>
        </div>
      </div>
      <SeasonalPreview config={config} images={images} device={device} />
      <div className="st-actions">
        <button type="reset" className="content-secondary" onClick={() => {
          // Back to the saved draft: the form resets the plain fields, this resets the rest.
          setKind(theme.kind);
          setActivation(theme.activation);
          setColors(Object.fromEntries(seasonalColorKeys.map((key) => [key, theme.draft.colors?.[key] ?? ""])) as Record<SeasonalColorKey, string>);
          setEffects(theme.draft.effects ?? {});
          setGreeting(theme.draft.greeting ?? "");
          setImages(imageUrls);
          setResetKey((value) => value + 1);
        }}>Hoàn tác thay đổi</button>
        <button type="submit" name="intent" value="save" className="content-secondary">Lưu nháp</button>
        <button type="submit" name="intent" value="publish" className="content-primary">Xuất bản</button>
      </div>
      {tooBig ? <p className="st-error" role="alert">Ảnh mới chọn nặng quá 4 MB cho một lần lưu. Hãy Lưu nháp với vài ảnh trước, rồi chọn tiếp các ảnh còn lại.</p> : null}
      <small className="content-meta">Khách chỉ thấy bản đã xuất bản. Lưu nháp không làm thay đổi app.</small>
    </aside>
  </form>;
}
