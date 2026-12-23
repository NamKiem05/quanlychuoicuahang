"use client";

import Link from "next/link";
import { useState } from "react";
import { parseCsv } from "@/lib/menu-import";
import { formatQuantity, maxImportRows, readIngredientSheet, type ImportRow } from "@/lib/inventory";
import { importIngredients, type ImportResult } from "../actions";

const maxSheetBytes = 2_000_000;
const templateHeader = ["Mã", "Tên nguyên liệu", "Nhóm", "Đơn vị tính", "Đơn vị mua", "Quy đổi", "Giá mua", "Tồn tối thiểu"];
const templateRows = [
  ["", "Thịt gà phi lê", "Thịt", "g", "kg", "1000", "120000", "2000"],
  ["", "Trứng gà", "Trứng", "quả", "vỉ 30", "30", "90000", "30"],
  ["", "Dầu ăn", "Gia vị", "ml", "can 5 lít", "5000", "250000", "1000"],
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

/** Reads the sheet, shows every row with its problem, and creates the good rows in one request. */
export default function IngredientImporter({ storeId }: { storeId: string }) {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
      setTruncated(sheet.truncated);
    } finally {
      setBusy(false);
    }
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

  if (result) {
    return (
      <section className="fi-card" aria-live="polite">
        <p className="fi-ok">Đã thêm {result.created} nguyên liệu mới.</p>
        {result.skipped.length > 0 && <>
          <p className="fi-note st-gap-top">Bỏ qua {result.skipped.length} dòng:</p>
          <ul className="st-list">{result.skipped.map((item) => (
            <li key={item.row}><span>Dòng {result.sent[item.row - 1]?.row ?? item.row}: {item.name}</span>
              <small>{item.reason === "exists" ? "Tên hoặc mã đã có trong kho" : "Dữ liệu không hợp lệ"}</small></li>
          ))}</ul>
        </>}
        <div className="fi-form-actions">
          <Link className="fi-button" href="/dashboard/stock/ingredients">Xem danh sách nguyên liệu</Link>
          <button type="button" className="fi-button is-ghost" onClick={() => setResult(null)}>Nhập file khác</button>
        </div>
      </section>
    );
  }

  return (
    <section className="fi-card">
      <div className="fi-tools">
        <label className="fi-field"><span>Chọn file .xlsx hoặc .csv</span>
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={busy}
            onChange={(event) => { void read(event.target.files); event.target.value = ""; }} /></label>
        <button type="button" className="fi-button is-ghost" onClick={downloadTemplate}>Tải file mẫu</button>
      </div>
      <p className="fi-note">Cột bắt buộc: <b>Tên nguyên liệu</b> và <b>Đơn vị tính</b> (đơn vị tồn kho, ví dụ g, ml, cái). Không bắt buộc: Mã, Nhóm, Đơn vị mua và Quy đổi (1 đơn vị mua bằng bao nhiêu đơn vị tính), Giá mua (theo đơn vị mua), Tồn tối thiểu. Số lẻ dùng dấu phẩy, ví dụ 0,5. Tối đa {maxImportRows} dòng. Nguyên liệu trùng tên hoặc mã đã có sẽ được bỏ qua. Tồn kho không nhập ở đây: hãy kiểm kê sau khi nhập danh sách.</p>
      {message && <p className="admin-error" role="alert">{message}</p>}
      {rows && (
        <>
          <p className="fi-note">{good.length} dòng hợp lệ{bad ? `, ${bad} dòng có lỗi sẽ không được nhập` : ""}{truncated ? `. Chỉ đọc ${maxImportRows} dòng đầu.` : "."}</p>
          <div className="fi-table-wrap"><table className="fi-table st-import-table">
            <thead><tr><th>Dòng</th><th>Tên</th><th>Mã</th><th>Nhóm</th><th>Đơn vị</th><th>Đơn vị mua</th><th className="is-num">Giá mua</th><th className="is-num">Tối thiểu</th></tr></thead>
            <tbody>{rows.map((row) => "data" in row ? (
              <tr key={row.row}>
                <td>{row.row}</td><td>{row.data.name}</td><td>{row.data.code || <small>Tự đặt</small>}</td><td>{row.data.category || "—"}</td>
                <td>{row.data.base_unit}</td>
                <td>{row.data.purchase_unit ? `1 ${row.data.purchase_unit} = ${formatQuantity(row.data.purchase_factor)} ${row.data.base_unit}` : "—"}</td>
                <td className="is-num">{row.data.reference_price ? `${Number(row.data.reference_price).toLocaleString("vi-VN")} đ` : "—"}</td>
                <td className="is-num">{Number(row.data.min_stock) ? formatQuantity(row.data.min_stock) : "—"}</td>
              </tr>
            ) : (
              <tr key={row.row}><td>{row.row}</td><td>{row.name || "—"}</td><td colSpan={6} className="is-error">{row.error}</td></tr>
            ))}</tbody>
          </table></div>
          <div className="fi-form-actions">
            <button type="button" className="fi-button" disabled={busy || !good.length} onClick={() => void submit()}>
              {busy ? "Đang nhập…" : `Nhập ${good.length} nguyên liệu`}</button>
            <button type="button" className="fi-button is-ghost" disabled={busy} onClick={() => setRows(null)}>Chọn lại file</button>
          </div>
        </>
      )}
    </section>
  );
}
