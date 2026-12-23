"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { dishUnitMargin, formatMoneyInput, formatPercent, parseMoney } from "@/lib/finance";

export type CostDish = {
  product_id: string; name: string; status: string; category: string | null;
  price_vnd: number; sale_price_vnd: number | null; unit_cost_vnd: number | null;
  /** "recipe": the cost follows the dish's recipe in Stock and is not typed here. */
  method: "direct" | "recipe" | null; has_recipe: boolean;
};

const statusLabels: Record<string, string> = { active: "Đang bán", draft: "Nháp" };

/**
 * Dish cost table. A typed cost (method A) is edited here; a dish costed from its recipe (method B,
 * Stock › Công thức) is shown read-only with a link to the recipe. Shows the selling price (sale price
 * while one is set), the profit and margin per unit while typing; saved together with one button.
 */
export default function CostTable({ dishes }: { dishes: CostDish[] }) {
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(dishes.map((dish) => [dish.product_id, formatMoneyInput(dish.unit_cost_vnd)])));
  const [filter, setFilter] = useState<"all" | "missing">("all");
  const [search, setSearch] = useState("");

  const changed = useMemo(() => dishes.filter((dish) => {
    const value = parseMoney(typed[dish.product_id] ?? "");
    return (value ?? null) !== dish.unit_cost_vnd;
  }).length, [dishes, typed]);
  const missing = dishes.filter((dish) => !(typed[dish.product_id] ?? "").trim()).length;
  const needle = search.trim().toLocaleLowerCase("vi-VN");

  // Each visible row, and whether it starts a new category (a heading row goes before it).
  const rows = dishes.map((dish) => {
    const text = typed[dish.product_id] ?? "";
    return { dish, text, visible: (filter === "all" || !text.trim()) && (!needle || dish.name.toLocaleLowerCase("vi-VN").includes(needle)) };
  });
  const headings = new Set<string>();
  let lastCategory: string | null | undefined;
  for (const row of rows) {
    if (!row.visible) continue;
    if (row.dish.category !== lastCategory) headings.add(row.dish.product_id);
    lastCategory = row.dish.category;
  }
  return (
    <>
      <div className="fi-tools">
        <label className="fi-search"><span className="fi-sr">Tìm món</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm món" maxLength={100} /></label>
        <div className="fi-chips" role="group" aria-label="Lọc món">
          <button type="button" className="fi-chip" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Tất cả <span>{dishes.length}</span></button>
          <button type="button" className="fi-chip" aria-pressed={filter === "missing"} onClick={() => setFilter("missing")}>Chưa có giá vốn <span>{missing}</span></button>
        </div>
      </div>
      <div className="fi-table-wrap"><table className="fi-table fi-cost-table">
        <thead><tr><th>Món</th><th className="is-num">Giá bán</th><th className="is-num">Giá vốn / phần</th><th className="is-num">Lợi nhuận gộp / phần</th><th className="is-num">Biên gộp</th></tr></thead>
        <tbody>
          {rows.map(({ dish, text, visible }) => {
            const cost = text.trim() ? parseMoney(text) : null;
            const unit = dishUnitMargin(Number(dish.price_vnd), dish.sale_price_vnd === null ? null : Number(dish.sale_price_vnd), cost);
            const heading = headings.has(dish.product_id);
            return [
              heading ? <tr key={`c-${dish.product_id}`} className="fi-group-row"><th colSpan={5}>{dish.category ?? "Chưa phân loại"}</th></tr> : null,
              <tr key={dish.product_id} hidden={!visible}>
                <td><b>{dish.name}</b>{dish.status !== "active" && <small>{statusLabels[dish.status] ?? dish.status}</small>}</td>
                <td className="is-num">{unit.selling.toLocaleString("vi-VN")} đ{unit.selling !== Number(dish.price_vnd) && <small>Giá gốc {Number(dish.price_vnd).toLocaleString("vi-VN")} đ</small>}</td>
                <td className="is-num">{dish.method === "recipe" ? <>
                  {dish.unit_cost_vnd === null ? "—" : `${Number(dish.unit_cost_vnd).toLocaleString("vi-VN")} đ`}
                  <small><Link className="fi-link" href={`/dashboard/stock/recipes/dishes/${dish.product_id}`}>Theo công thức</Link></small>
                </> : <>
                  <input type="hidden" name={`was_${dish.product_id}`} value={dish.unit_cost_vnd === null ? "" : String(dish.unit_cost_vnd)} />
                  <span className="fi-money-input is-compact">
                    <input name={`cost_${dish.product_id}`} inputMode="numeric" autoComplete="off" placeholder="Chưa nhập" value={text}
                      aria-label={`Giá vốn ${dish.name}`}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, "").slice(0, 9);
                        setTyped((current) => ({ ...current, [dish.product_id]: digits ? Number(digits).toLocaleString("vi-VN") : "" }));
                      }} />
                    <span aria-hidden="true">đ</span>
                  </span>
                  {dish.has_recipe && <small><Link className="fi-link" href={`/dashboard/stock/recipes/dishes/${dish.product_id}`}>Có công thức</Link></small>}
                </>}</td>
                <td className="is-num">{unit.profit === null ? <small>—</small> : `${unit.profit.toLocaleString("vi-VN")} đ`}</td>
                <td className="is-num">{formatPercent(unit.margin)}</td>
              </tr>,
            ];
          })}
        </tbody>
      </table></div>
      <div className="fi-savebar">
        <span>{changed ? `${changed} món đã thay đổi` : "Chưa có thay đổi"}</span>
        <button type="submit" className="fi-button" disabled={!changed}>Lưu giá vốn</button>
      </div>
    </>
  );
}
