"use client";

import Link from "next/link";
import { useState } from "react";
import { dishUnitMargin, formatPercent } from "@/lib/finance";

export type CostDish = {
  product_id: string; name: string; status: string; category: string | null;
  price_vnd: number; sale_price_vnd: number | null; unit_cost_vnd: number | null;
  has_recipe: boolean;
  /** Recipe lines without a price (null without a recipe): the dish has no cost until they have one. */
  recipe_missing: number | null;
};

const statusLabels: Record<string, string> = { active: "Đang bán", draft: "Nháp" };

/**
 * Dish cost table, read only: every cost comes from the dish's recipe in Kho › Công thức món
 * (202612260008). Shows the selling price (sale price while one is set), the cost, profit and margin
 * per portion, and a link to create or open the recipe.
 */
export default function CostTable({ dishes }: { dishes: CostDish[] }) {
  const [filter, setFilter] = useState<"all" | "missing">("all");
  const [search, setSearch] = useState("");
  const missing = dishes.filter((dish) => dish.unit_cost_vnd === null).length;
  const needle = search.trim().toLocaleLowerCase("vi-VN");

  const rows = dishes.filter((dish) => (filter === "all" || dish.unit_cost_vnd === null)
    && (!needle || dish.name.toLocaleLowerCase("vi-VN").includes(needle)));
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
      {rows.length ? (
        <div className="fi-table-wrap"><table className="fi-table fi-cost-table">
          <thead><tr><th>Món</th><th className="is-num">Giá bán</th><th className="is-num">Giá vốn / phần</th><th className="is-num">Lợi nhuận gộp / phần</th><th className="is-num">Biên gộp</th></tr></thead>
          <tbody>
            {rows.flatMap((dish, index) => {
              const cost = dish.unit_cost_vnd === null ? null : Number(dish.unit_cost_vnd);
              const unit = dishUnitMargin(Number(dish.price_vnd), dish.sale_price_vnd === null ? null : Number(dish.sale_price_vnd), cost);
              const recipeHref = `/dashboard/stock/recipes/dishes/${dish.product_id}`;
              const heading = index === 0 || rows[index - 1].category !== dish.category;
              return [
                heading ? <tr key={`c-${dish.product_id}`} className="fi-group-row"><th colSpan={5}>{dish.category ?? "Chưa phân loại"}</th></tr> : null,
                <tr key={dish.product_id}>
                  <td><b>{dish.name}</b>{dish.status !== "active" && <small>{statusLabels[dish.status] ?? dish.status}</small>}</td>
                  <td className="is-num">{unit.selling.toLocaleString("vi-VN")} đ{unit.selling !== Number(dish.price_vnd) && <small>Giá gốc {Number(dish.price_vnd).toLocaleString("vi-VN")} đ</small>}</td>
                  <td className="is-num">
                    {cost === null ? "—" : `${cost.toLocaleString("vi-VN")} đ`}
                    <small>{!dish.has_recipe ? <Link className="fi-link" href={`${recipeHref}?add=1`}>+ Tạo công thức</Link>
                      : Number(dish.recipe_missing) > 0 ? <Link className="fi-link fi-cost-missing" href={recipeHref}>Công thức thiếu giá {dish.recipe_missing} dòng</Link>
                      : <Link className="fi-link" href={recipeHref}>Xem công thức</Link>}</small>
                  </td>
                  <td className="is-num">{unit.profit === null ? <small>—</small> : `${unit.profit.toLocaleString("vi-VN")} đ`}</td>
                  <td className="is-num">{formatPercent(unit.margin)}</td>
                </tr>,
              ];
            })}
          </tbody>
        </table></div>
      ) : (
        <div className="fi-empty"><b>{filter === "missing" && !needle ? "Món nào cũng đã có giá vốn" : "Không có món nào khớp"}</b>
          <p>{filter === "missing" && !needle ? "Mọi món đều có công thức đủ giá nguyên liệu." : "Thử tìm bằng tên khác."}</p></div>
      )}
    </>
  );
}
