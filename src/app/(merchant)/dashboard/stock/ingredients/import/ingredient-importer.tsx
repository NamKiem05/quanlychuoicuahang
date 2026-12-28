"use client";

import { useState, type DragEvent } from "react";
import { parseCsv } from "@/lib/menu-import";
import { formatQuantity, maxImportRows, readIngredientSheet, type ImportRow } from "@/lib/inventory";
import { useStockDialog } from "../../stock-dialog";
import { importIngredients, type ImportResult } from "../actions";

const maxSheetBytes = 2_000_000;
const templateHeader = ["Mã", "Tên nguyên liệu", "Nhóm", "Đơn vị tính", "Đơn vị mua", "Quy đổi", "Giá mua", "Tồn tối thiểu"];
const templateRows = [
  ["", "Thịt gà phi lê", "Thịt", "g", "kg", "1000", "120000", "2000"],
  ["", "Trứng gà", "Trứng", "quả", "vỉ 30", "30", "90000", "30"],
  ["", "Dầu ăn", "Gia vị", "ml", "can 5 lít", "5000", "250000", "1000"],
];

/** The columns of the sheet, explained before a file is chosen. */
const requiredColumns = [
  ["Tên nguyên liệu", "Ví dụ: Thịt gà phi lê"],
  ["Đơn vị tính", "Đơn vị tồn kho, ví dụ g, ml, cái, quả"],
];
const optionalColumns = [
  ["Mã", "Để trống thì hệ thống tự đặt"],
  ["Nhóm", "Ví dụ: Thịt, Rau, Gia vị"],
  ["Đơn vị mua", "Đơn vị khi mua hàng, ví dụ kg, thùng"],
  ["Quy đổi", "1 đơn vị mua bằng bao nhiêu đơn vị tính"],
  ["Giá mua", "Giá của 1 đơn vị mua"],
  ["Tồn tối thiểu", "Dưới mức này kho báo sắp hết"],
];

/** The cells of the first sheet of an .xlsx file or of a CSV file, read in the browser; or an error message. */
async function readSpreadsheet(file: File): Promise<unknown[][] | string> {
  if (file.size > maxSheetBytes) return "File quá lớn (tối đa 2 MB).";
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const source = await file.text();
    if (source.includes("\uFFFD")) return "File CSV bị lỗi phông tiếng Việt. Trong Excel, hãy lưu lại kiểu “CSV UTF-8” hoặc dạng .xlsx.";
    return parseCsv(source);
  }
  if (!name.endsWith(".xlsx")) return "Chỉ nhận file Excel .xlsx hoặc .csv.";
  try {
    const { readSheet } = await import("read-excel-file/browser");
    return await readSheet(file, { worker: false });
  } catch {
    return "Không mở được file. Hãy kiểm tra lại file .xlsx hoặc tải file mẫu để điền.";
  }
}

function downloadTemplate() {
  const quote = (cell: string) => /[",\n;]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  const text = `\uFEFF${[templateHeader, ...templateRows].map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  link.download = "mau-nguyen-lieu.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * "Nhập từ Excel" dialog of the ingredient list: pick (or drop) a sheet, check every row with its
 * problem, then create the good rows in one request. The action refreshes the list behind the dialog.
 */
export default function IngredientImporter({ storeId }: { storeId: string }) {
  const dialog = useStockDialog();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<Exclude<ImportResult, { error: string }> & { sent: ImportRow[] } | null>(null);

  async function read(files: FileList | null) {
    const file = files?.[0];
    setMessage(null); setResult(null); setRows(null);
    if (!file) return;
    setBusy(true);
    try {
      const cells = await readSpreadsheet(file);
      if (typeof cells === "string") { setMessage(cells); return; }
      const sheet = readIngredientSheet(cells);
      if (!sheet.ok) { setMessage("Không tìm thấy dòng tiêu đề có cột “Tên nguyên liệu” và “Đơn vị tính”. Hãy dùng file mẫu."); return; }
      if (!sheet.rows.length) { setMessage("File không có dòng nguyên liệu nào."); return; }
      setRows(sheet.rows);
      setFileName(file.name);
      setTruncated(sheet.truncated);
    } finally {
      setBusy(false);
    }
  }

  function drop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!busy) void read(event.dataTransfer.files);
  }

  const good = rows?.filter((row): row is Extract<ImportRow, { data: unknown }> => "data" in row) ?? [];
  const bad = (rows?.length ?? 0) - good.length;

  async function submit() {
    setBusy(true); setMessage(null);
    try {
      const answer = await importIngredients(good.map((row) => row.data), storeId);
      if ("error" in answer) { setMessage(answer.error); return; }
      setResult({ ...answer, sent: good });
      setRows(null);
    } catch {
      setMessage("Chưa nhập được danh sách. Hãy thử lại.");
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    setResult(null); setRows(null); setMessage(null); setFileName("");
  }

  if (result) {
    return (
      <section className="sk-import" aria-live="polite">
        <p className="ui-alert ui-alert-success">Đã thêm {result.created} nguyên liệu mới vào danh sách.</p>
        {result.skipped.length > 0 && <>
          <p className="sk-import-sub">Bỏ qua {result.skipped.length} dòng</p>
          <ul className="sk-list">{result.skipped.map((item) => (
            <li key={item.row}><span>Dòng {result.sent[item.row - 1]?.row ?? item.row}: {item.name}</span>
              <small>{item.reason === "exists" ? "Tên hoặc mã đã có trong kho" : "Dữ liệu không hợp lệ"}</small></li>
          ))}</ul>
        </>}
        <p className="sk-note sk-gap-top">Tồn kho của nguyên liệu mới đang là 0. Hãy tạo phiếu kiểm kê để ghi tồn đầu kỳ.</p>
        <div className="ui-form-actions sk-form-foot">
          <button type="button" className="ui-btn ui-btn-primary" onClick={() => dialog?.close()}>Xong</button>
          <button type="button" className="ui-btn" onClick={restart}>Nhập file khác</button>
        </div>
      </section>
    );
  }

  if (rows) {
    return (
      <section className="sk-import">
        <div className="sk-import-file">
          <span className="sk-import-file-icon" aria-hidden="true">{fileName.toLowerCase().endsWith(".csv") ? "CSV" : "XLSX"}</span>
          <div><b>{fileName}</b><small>{rows.length} dòng đã đọc{truncated ? `, chỉ lấy ${maxImportRows} dòng đầu` : ""}</small></div>
        </div>
        <div className="sk-import-counts">
          <span className="ui-badge ui-badge-success"><b>{good.length}</b> dòng hợp lệ</span>
          {bad > 0 && <span className="ui-badge ui-badge-danger"><b>{bad}</b> dòng có lỗi, sẽ không được nhập</span>}
        </div>
        {message && <p className="ui-alert ui-alert-danger" role="alert">{message}</p>}
        <div className="ui-table-wrap"><table className="ui-table sk-import-table">
          <thead><tr><th>Dòng</th><th>Tên</th><th>Mã</th><th>Nhóm</th><th>Đơn vị</th><th>Đơn vị mua</th><th className="ui-num">Giá mua</th><th className="ui-num">Tối thiểu</th></tr></thead>
          <tbody>{rows.map((row) => "data" in row ? (
            <tr key={row.row}>
              <td>{row.row}</td><td><b>{row.data.name}</b></td><td>{row.data.code || <small>Tự đặt</small>}</td><td>{row.data.category || "—"}</td>
              <td>{row.data.base_unit}</td>
              <td>{row.data.purchase_unit ? `1 ${row.data.purchase_unit} = ${formatQuantity(row.data.purchase_factor)} ${row.data.base_unit}` : "—"}</td>
              <td className="ui-num">{row.data.reference_price ? `${Number(row.data.reference_price).toLocaleString("vi-VN")} đ` : "—"}</td>
              <td className="ui-num">{Number(row.data.min_stock) ? formatQuantity(row.data.min_stock) : "—"}</td>
            </tr>
          ) : (
            <tr key={row.row} className="is-error-row"><td>{row.row}</td><td>{row.name || "—"}</td><td colSpan={6} className="is-error">{row.error}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="ui-form-actions sk-form-foot">
          <button type="button" className="ui-btn ui-btn-primary" disabled={busy || !good.length} onClick={() => void submit()}>
            {busy ? "Đang nhập…" : `Nhập ${good.length} nguyên liệu`}</button>
          <button type="button" className="ui-btn" disabled={busy} onClick={restart}>Chọn file khác</button>
        </div>
      </section>
    );
  }

  return (
    <section className="sk-import">
      <label className={`sk-import-drop${dragging ? " is-dragging" : ""}${busy ? " is-busy" : ""}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
        <input className="sr-only" type="file" disabled={busy}
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(event) => { void read(event.target.files); event.target.value = ""; }} />
        <svg className="sk-import-drop-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v3.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V14" /></svg>
        <b>{busy ? "Đang đọc file…" : "Chọn file Excel hoặc kéo thả vào đây"}</b>
        <small>File .xlsx hoặc .csv, tối đa 2 MB và {maxImportRows} dòng</small>
      </label>
      {message && <p className="ui-alert ui-alert-danger" role="alert">{message}</p>}

      <div className="sk-import-template">
        <div><b>Chưa có file?</b><span>Tải file mẫu, điền theo từng cột rồi chọn file ở trên.</span></div>
        <button type="button" className="ui-btn" onClick={downloadTemplate}>Tải file mẫu</button>
      </div>

      <div className="sk-import-columns">
        <div>
          <p className="sk-import-sub">Cột bắt buộc</p>
          <dl>{requiredColumns.map(([name, hint]) => <div key={name}><dt>{name}</dt><dd>{hint}</dd></div>)}</dl>
        </div>
        <div>
          <p className="sk-import-sub">Cột không bắt buộc</p>
          <dl>{optionalColumns.map(([name, hint]) => <div key={name}><dt>{name}</dt><dd>{hint}</dd></div>)}</dl>
        </div>
      </div>
      <ul className="sk-import-rules">
        <li>Số lẻ dùng dấu phẩy, ví dụ 0,5.</li>
        <li>Nguyên liệu trùng tên hoặc mã đã có trong kho sẽ được bỏ qua.</li>
        <li>Tồn kho không nhập ở đây: sau khi nhập danh sách, hãy tạo phiếu kiểm kê.</li>
      </ul>
    </section>
  );
}
