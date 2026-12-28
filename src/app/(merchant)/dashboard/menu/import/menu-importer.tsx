"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { maxImportedDishes, maxMenuPhotoBytes, maxMenuPhotos, maxMenuPhotosBytes, menuPhotoLongestSide, parseCsv, readMenuSheet, type ImportedDish } from "@/lib/menu-import";
import { readMenuPhotosAction, saveImportedDishes } from "./actions";

type Photo = { id: string; file: File; url: string };
type Row = {
  key: string; include: boolean; category: string; name: string; description: string; price: string;
  sizes: { key: string; name: string; price: string }[];
};
type Source = "excel" | "photo";

const maxSheetBytes = 2_000_000;
const templateHref = "/templates/mau-thuc-don.xlsx";
/** U+FFFD: what a CSV saved in a legacy code page turns Vietnamese letters into when read as UTF-8. */
const replacementCharacter = String.fromCharCode(0xfffd);
const digits = (value: string) => value.replace(/\D/g, "").slice(0, 10);
const money = (value: string) => value ? Number(value).toLocaleString("vi-VN") : "";
let nextKey = 0;
const newKey = () => `k${++nextKey}`;

function toRows(dishes: ImportedDish[]): Row[] {
  return dishes.map((dish) => ({
    key: newKey(), include: true, category: dish.category, name: dish.name, description: dish.description,
    price: dish.price_vnd === null ? "" : String(dish.price_vnd),
    sizes: dish.sizes.map((size) => ({ key: newKey(), name: size.name, price: String(size.price_vnd) })),
  }));
}

/** A photo as a JPEG whose longest side is at most 1568 px: enough to read a menu, and a small upload. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, menuPhotoLongestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("encode")), "image/jpeg", 0.86));
}

/** The cells of the first sheet of an .xlsx file or of a CSV file, read in the browser; or an error message. */
async function readSpreadsheet(file: File): Promise<unknown[][] | string> {
  if (file.size > maxSheetBytes) return "File quá lớn. Thực đơn thường chỉ vài chục KB, hãy kiểm tra lại file.";
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const source = await file.text();
    if (source.includes(replacementCharacter)) return "File CSV bị lỗi phông tiếng Việt. Trong Excel, hãy lưu lại với kiểu “CSV UTF-8” hoặc dạng .xlsx.";
    return parseCsv(source);
  }
  if (name.endsWith(".xls")) return "File .xls (Excel cũ) chưa được hỗ trợ. Hãy mở file và lưu lại dạng .xlsx.";
  if (!name.endsWith(".xlsx")) return "Chỉ nhận file Excel .xlsx hoặc .csv.";
  try {
    const { readSheet } = await import("read-excel-file/browser");
    return await readSheet(file, { worker: false });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "";
    return code === "XLS_FILE_NOT_SUPPORTED" ? "Đây là file .xls (Excel cũ). Hãy mở file và lưu lại dạng .xlsx."
      : "Không mở được file. Hãy kiểm tra lại file .xlsx hoặc tải file mẫu để điền.";
  }
}

export default function MenuImporter({ storeId, photos: photoQuota, existingCategories, onDone }: {
  storeId: string; photos: { used: number; limit: number } | null; existingCategories: string[];
  /** Saved: the dialog closes (the action refreshes the menu instead of redirecting). */
  onDone: () => void;
}) {
  const [source, setSource] = useState<Source>("excel");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [used, setUsed] = useState(photoQuota?.used ?? 0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  const photoInput = useRef<HTMLInputElement>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const photosRef = useRef(photos);
  useEffect(() => { photosRef.current = photos; }, [photos]);
  useEffect(() => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)), []);

  const limit = photoQuota?.limit ?? 0;
  const remaining = Math.max(0, limit - used);
  const chosen = rows?.filter((row) => row.include) ?? [];
  const missingPrice = chosen.filter((row) => row.sizes.length ? row.sizes.some((size) => !size.price) : !row.price).length;
  const categoryNames = useMemo(() => [...new Set([...existingCategories, ...(rows ?? []).map((row) => row.category).filter(Boolean)])], [existingCategories, rows]);

  function choose(next: Source) {
    setSource(next);
    setError("");
  }

  function readSheetFile(files: FileList | null) {
    const file = files?.[0];
    if (sheetInput.current) sheetInput.current.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    startReading(async () => {
      const cells = await readSpreadsheet(file);
      if (typeof cells === "string") { setError(cells); return; }
      const result = readMenuSheet(cells);
      if (!result.ok) { setError("Không tìm thấy dòng tiêu đề có cột “Tên món” và “Giá”. Hãy điền theo file mẫu."); return; }
      if (!result.dishes.length) { setError("File chưa có món nào. Hãy điền tên món và giá bên dưới dòng tiêu đề."); return; }
      const notes = [
        result.truncated ? `Mỗi lần chỉ nhập được ${maxImportedDishes} món, các món sau đó đã được bỏ qua.` : "",
        result.skipped ? `${result.skipped} dòng bị bỏ qua vì thiếu tên món hoặc trùng món.` : "",
      ].filter(Boolean);
      setNotice(notes.join(" "));
      setRows(toRows(result.dishes));
    });
  }

  function addPhotos(files: FileList | null) {
    setError("");
    const picked = Array.from(files ?? []).filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type));
    if (files?.length && picked.length < files.length) setError("Chỉ nhận ảnh JPG, PNG hoặc WebP.");
    const room = maxMenuPhotos - photos.length;
    if (picked.length > room) setError(`Mỗi lần đọc tối đa ${maxMenuPhotos} ảnh.`);
    setPhotos((current) => [...current, ...picked.slice(0, room).map((file) => ({ id: newKey(), file, url: URL.createObjectURL(file) }))]);
    if (photoInput.current) photoInput.current.value = "";
  }

  function removePhoto(id: string) {
    setPhotos((current) => current.filter((photo) => {
      if (photo.id === id) URL.revokeObjectURL(photo.url);
      return photo.id !== id;
    }));
  }

  function readPhotos() {
    setError("");
    setNotice("");
    startReading(async () => {
      const form = new FormData();
      form.set("__active_store_id", storeId);
      let total = 0;
      try {
        for (const photo of photos) {
          const small = await shrink(photo.file);
          if (small.size > maxMenuPhotoBytes) { setError("Có một ảnh quá nặng dù đã thu nhỏ. Hãy chụp lại ảnh đó rồi thử lại."); return; }
          total += small.size;
          form.append("photo", small, `${photo.id}.jpg`);
        }
      } catch {
        setError("Không mở được một trong các ảnh. Hãy chọn ảnh JPG hoặc PNG khác.");
        return;
      }
      // Checked here too: a request over the host's limit is refused before the server can explain why.
      if (total > maxMenuPhotosBytes) { setError("Các ảnh quá nặng để gửi một lần. Hãy bớt 1–2 ảnh rồi đọc lại."); return; }
      let result: Awaited<ReturnType<typeof readMenuPhotosAction>>;
      try {
        result = await readMenuPhotosAction(form);
      } catch {
        setError("Chưa gửi được ảnh. Hãy kiểm tra kết nối, bớt số ảnh rồi thử lại.");
        return;
      }
      if (!result.ok) { setError(result.message); return; }
      setUsed(result.used);
      if (!result.isMenu || !result.dishes.length) {
        setError(result.isMenu ? "Không tìm thấy món nào trong ảnh. Hãy chụp rõ hơn rồi thử lại." : "Ảnh này có vẻ không phải thực đơn. Hãy chọn ảnh thực đơn của quán.");
        return;
      }
      setRows(toRows(result.dishes));
    });
  }

  function update(key: string, change: Partial<Row>) {
    setRows((current) => current?.map((row) => row.key === key ? { ...row, ...change } : row) ?? null);
  }

  function updateSize(rowKey: string, sizeKey: string, change: Partial<Row["sizes"][number]>) {
    setRows((current) => current?.map((row) => row.key !== rowKey ? row
      : { ...row, sizes: row.sizes.map((size) => size.key === sizeKey ? { ...size, ...change } : size) }) ?? null);
  }

  function removeSize(rowKey: string, sizeKey: string) {
    // A dish keeps at least two sizes or none; removing one of two keeps the other's price as the dish price.
    setRows((current) => current?.map((row) => {
      if (row.key !== rowKey) return row;
      const sizes = row.sizes.filter((size) => size.key !== sizeKey);
      return sizes.length >= 2 ? { ...row, sizes } : { ...row, sizes: [], price: sizes[0]?.price ?? row.price };
    }) ?? null);
  }

  function save() {
    setError("");
    if (!chosen.length) { setError("Hãy chọn ít nhất một món để thêm."); return; }
    if (missingPrice) { setError("Còn món chưa có giá. Hãy nhập giá hoặc bỏ chọn món đó."); return; }
    const dishes = chosen.map((row) => ({
      category: row.category, name: row.name, description: row.description,
      price_vnd: row.sizes.length ? null : Number(row.price),
      sizes: row.sizes.map((size) => ({ name: size.name, price_vnd: Number(size.price) })),
    }));
    startSaving(async () => {
      const form = new FormData();
      form.set("__active_store_id", storeId);
      form.set("dishes", JSON.stringify(dishes));
      form.set("stay", "1");
      const message = await saveImportedDishes(form);
      if (message) setError(message);
      else onDone();
    });
  }

  function startOver() {
    setRows(null);
    setError("");
    setNotice("");
  }

  if (rows) {
    const groups = new Set(chosen.map((row) => row.category.trim().toLowerCase()).filter(Boolean)).size;
    return (
      <section className="mi-step" aria-label="Món sẽ thêm">
        <div className="mi-review-head">
          <div>
            <h3>Kiểm tra danh sách món</h3>
            <p>Đã chọn <b>{chosen.length}</b>/{rows.length} món{groups ? ` trong ${groups} danh mục` : ""}. Sửa lại tên, giá hoặc danh mục nếu cần.</p>
          </div>
          <label className="mi-all"><input type="checkbox" checked={chosen.length === rows.length}
            onChange={(event) => setRows(rows.map((row) => ({ ...row, include: event.target.checked })))} /> Chọn tất cả</label>
        </div>
        {notice && <p className="ui-alert ui-alert-info" role="status">{notice}</p>}
        <datalist id="mi-categories">{categoryNames.map((name) => <option key={name} value={name} />)}</datalist>
        <div className="ui-table-wrap">
          <table className="ui-table mi-table">
            <thead><tr><th scope="col"><span className="sr-only">Chọn</span></th><th scope="col">Tên món</th><th scope="col">Danh mục</th>
              <th scope="col">Giá (₫)</th><th scope="col">Mô tả</th></tr></thead>
            <tbody>{rows.map((row) => {
              const noPrice = row.include && (row.sizes.length ? row.sizes.some((size) => !size.price) : !row.price);
              return <tr key={row.key} className={row.include ? undefined : "is-off"}>
                <td><input type="checkbox" checked={row.include} aria-label={`Chọn ${row.name}`} onChange={(event) => update(row.key, { include: event.target.checked })} /></td>
                <td><input className="ui-input" value={row.name} maxLength={160} aria-label="Tên món" onChange={(event) => update(row.key, { name: event.target.value })} /></td>
                <td><input className="ui-input" list="mi-categories" value={row.category} maxLength={100} placeholder="Chưa phân loại" aria-label="Danh mục"
                  onChange={(event) => update(row.key, { category: event.target.value })} /></td>
                <td>{row.sizes.length ? <div className="mi-sizes">{row.sizes.map((size) => <div key={size.key} className="mi-size">
                  <input className="ui-input" value={size.name} maxLength={80} aria-label="Kích cỡ" onChange={(event) => updateSize(row.key, size.key, { name: event.target.value })} />
                  <input className={`ui-input mi-price${size.price ? "" : " is-missing"}`} inputMode="numeric" value={money(size.price)} aria-label={`Giá ${size.name}`}
                    onChange={(event) => updateSize(row.key, size.key, { price: digits(event.target.value) })} />
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`Bỏ kích cỡ ${size.name}`} onClick={() => removeSize(row.key, size.key)}><SidebarIcon name="close" /></button>
                </div>)}</div>
                  : <input className={`ui-input mi-price${noPrice ? " is-missing" : ""}`} inputMode="numeric" value={money(row.price)} placeholder="Nhập giá"
                    aria-label="Giá" onChange={(event) => update(row.key, { price: digits(event.target.value) })} />}</td>
                <td><input className="ui-input" value={row.description} maxLength={2000} placeholder="—" aria-label="Mô tả" onChange={(event) => update(row.key, { description: event.target.value })} /></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="ui-hint">Món được thêm ở trạng thái <b>Nháp</b>: khách chưa thấy cho tới khi bạn thêm ảnh món và bật bán. Danh mục chưa có sẽ được tạo mới. Món có nhiều kích cỡ sẽ có tùy chọn bắt buộc “Kích cỡ”.</p>
        {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
        <div className="mi-actions">
          <button type="button" className="ui-btn" onClick={startOver} disabled={saving}>Chọn file khác</button>
          <button type="button" className="ui-btn ui-btn-primary" onClick={save} disabled={saving || !chosen.length}>
            {saving ? "Đang thêm…" : `Thêm ${chosen.length} món vào thực đơn`}</button>
        </div>
      </section>
    );
  }

  return (
    <section className="mi-step" aria-busy={reading}>
      {photoQuota && <div className="ui-segmented" role="group" aria-label="Cách nhập">
        <button type="button" aria-pressed={source === "excel"} disabled={reading} onClick={() => choose("excel")}>Từ file Excel</button>
        <button type="button" aria-pressed={source === "photo"} disabled={reading} onClick={() => choose("photo")}>Từ ảnh chụp (AI)</button>
      </div>}

      {source === "excel" ? <>
        <ol className="mi-steps">
          <li><b>Tải file mẫu</b> và mở bằng Excel hoặc Google Sheets. <a href={templateHref} download>Tải file mẫu (.xlsx)</a></li>
          <li><b>Điền món</b> theo các cột bên dưới. Có thể xóa các dòng ví dụ.</li>
          <li><b>Chọn file</b> đã điền để xem trước và sửa trước khi thêm.</li>
        </ol>
        <div className="ui-table-wrap">
          <table className="ui-table mi-guide">
            <thead><tr><th scope="col">Cột</th><th scope="col">Cách điền</th></tr></thead>
            <tbody>
              <tr><td><b>Danh mục</b></td><td>Nhóm món, ví dụ “Món chính”. Để trống thì lấy danh mục của dòng phía trên.</td></tr>
              <tr><td><b>Tên món</b> *</td><td>Bắt buộc.</td></tr>
              <tr><td><b>Giá</b> *</td><td>Số tiền, ví dụ 45000, 45.000 hoặc 45k.</td></tr>
              <tr><td><b>Kích cỡ</b></td><td>Món có nhiều cỡ: mỗi cỡ một dòng, cùng tên món, ví dụ dòng “M” 30000 và dòng “L” 38000.</td></tr>
              <tr><td><b>Mô tả</b></td><td>Không bắt buộc.</td></tr>
            </tbody>
          </table>
        </div>
        <label className={`mi-drop${reading ? " is-disabled" : ""}`}>
          <input ref={sheetInput} type="file" disabled={reading}
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(event) => readSheetFile(event.target.files)} />
          <span className="mi-drop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5" /><path d="m9 12 6 6m0-6-6 6" /></svg>
          </span>
          <b>{reading ? "Đang đọc file…" : "Chọn file Excel thực đơn"}</b>
          <small>File .xlsx hoặc .csv · tối đa {maxImportedDishes} món mỗi lần</small>
        </label>
        {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
      </> : <>
        <p className="ui-hint">Còn <b>{remaining}</b>/{limit} lượt đọc ảnh trong tháng này</p>
        <label className={`mi-drop${photos.length >= maxMenuPhotos || reading ? " is-disabled" : ""}`}>
          <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={photos.length >= maxMenuPhotos || reading}
            onChange={(event) => addPhotos(event.target.files)} />
          <span className="mi-drop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          </span>
          <b>Chọn hoặc chụp ảnh thực đơn</b>
          <small>Tối đa {maxMenuPhotos} ảnh mỗi lần · JPG, PNG, WebP</small>
        </label>
        {photos.length > 0 && <ul className="mi-photos">{photos.map((photo, index) => <li key={photo.id}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview (blob URL) */}
          <img src={photo.url} alt={`Ảnh thực đơn ${index + 1}`} />
          <button type="button" className="ui-btn ui-btn-icon ui-btn-sm" aria-label={`Bỏ ảnh ${index + 1}`} onClick={() => removePhoto(photo.id)} disabled={reading}><SidebarIcon name="close" /></button>
        </li>)}</ul>}
        <ul className="mi-tips">
          <li>Chụp thẳng, đủ sáng, chữ và giá rõ nét.</li>
          <li>Mỗi ảnh một trang; thực đơn nhiều trang thì chọn tất cả trong một lần.</li>
          <li>Bạn sẽ được xem và sửa lại trước khi thêm vào thực đơn.</li>
        </ul>
        {error && <p className="ui-alert ui-alert-danger" role="alert">{error}</p>}
        <div className="mi-actions">
          <button type="button" className="ui-btn ui-btn-primary" onClick={readPhotos} disabled={reading || !photos.length || remaining <= 0}>
            {reading ? <><span className="mi-spinner" aria-hidden="true" /> Đang đọc thực đơn…</> : "Đọc thực đơn"}</button>
        </div>
        {reading && <p className="ui-hint" role="status">Việc đọc ảnh có thể mất 1–3 phút. Bạn đừng đóng trang nhé.</p>}
      </>}
    </section>
  );
}
