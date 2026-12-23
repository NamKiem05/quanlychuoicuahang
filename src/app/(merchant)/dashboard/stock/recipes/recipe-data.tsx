import Link from "next/link";
import { costSourceLabel, formatQuantity, formatUnitCost, withWaste, type RecipeEditorLine } from "@/lib/inventory";
import { Money, formatTime } from "../stock-ui";
import type { Supabase } from "../stock-data";
import type { RecipeOption } from "./recipe-form";

/*
 * Recipes (/dashboard/stock/recipes, migration 202612240001): shared types, loaders and read views.
 * Every inventory_* function checks the member and the plan again; costs come back null for staff.
 */

export type RecipeLine = {
  line_no: number; ingredient_id: string | null; prep_id: string | null; name: string; code: string | null; unit: string;
  inactive: boolean; quantity: number; waste_pct: number; unit_cost: number | null; cost_source: string | null; cost: number | null;
};
export type RecipeVersion = {
  version: number; yield_qty: number; yield_unit: string; note: string; created_at: string; created_by_name: string | null;
  lines: { ingredient_id: string | null; prep_id: string | null; name: string; unit: string; quantity: number; waste_pct: number }[];
};
export type RecipeDetail = {
  id: string; kind: "dish" | "prep"; name: string | null; yield_qty: number; yield_unit: string; active: boolean; version: number;
  note: string; updated_at: string; updated_by_name: string | null; cost: number | null; missing: number; lines: RecipeLine[];
};
export type RecipePage = {
  can_see_cost: boolean;
  product: { id: string; name: string; status: string; category: string | null; price_vnd: number; sale_price_vnd: number | null } | null;
  costing: { method: "direct" | "recipe"; unit_cost_vnd: number | null } | null;
  recipe: RecipeDetail | null;
  used_in: { recipe_id: string; kind: "dish" | "prep"; product_id: string | null; name: string }[] | null;
  versions: RecipeVersion[] | null;
};

export const recipeMigrationText = "Cần chạy migration 202612240001_inventory_recipes.sql trước khi dùng công thức món.";

/** The editor's options; lines already in the recipe stay selectable even when stopped. */
export async function loadRecipeOptions(supabase: Supabase, storeId: string, current: RecipeLine[] = [], exceptPrep?: string) {
  const { data, error } = await supabase.rpc("inventory_recipe_options", { p_store: storeId });
  const raw = (data ?? { ingredients: [], preps: [] }) as {
    ingredients: { id: string; name: string; category: string; unit: string; unit_cost: number | null; cost_source: string | null }[];
    preps: { id: string; name: string; unit: string; unit_cost: number | null }[];
  };
  const options: RecipeOption[] = [
    ...raw.ingredients.map((item) => ({ ref: `i:${item.id}`, name: item.name, group: item.category || "Chưa phân nhóm", unit: item.unit,
      unitCost: item.unit_cost === null ? null : Number(item.unit_cost), source: item.cost_source })),
    ...raw.preps.filter((item) => item.id !== exceptPrep).map((item) => ({ ref: `p:${item.id}`, name: item.name, group: "Bán thành phẩm", unit: item.unit,
      unitCost: item.unit_cost === null ? null : Number(item.unit_cost), source: item.unit_cost === null ? null : "prep" })),
  ];
  const known = new Set(options.map((option) => option.ref));
  for (const line of current) {
    const ref = line.ingredient_id ? `i:${line.ingredient_id}` : `p:${line.prep_id}`;
    if (known.has(ref)) continue;
    options.push({ ref, name: line.name, group: "Đã ngừng dùng", unit: line.unit, inactive: true,
      unitCost: line.unit_cost === null ? null : Number(line.unit_cost), source: line.cost_source });
  }
  return { error, options };
}

/** Lines of a saved recipe as the editor starts them. */
export function editorLines(lines: RecipeLine[]): RecipeEditorLine[] {
  return lines.map((line) => ({
    ref: line.ingredient_id ? `i:${line.ingredient_id}` : `p:${line.prep_id}`,
    quantity: formatQuantity(line.quantity), waste_pct: Number(line.waste_pct) ? String(Number(line.waste_pct)).replace(".", ",") : "",
  }));
}

/** Sub-navigation of the recipe pages; the cost analysis is the owner's. */
export function RecipeViews({ active, owner }: { active: "dishes" | "preps" | "costs"; owner: boolean }) {
  const views = [
    { key: "dishes", href: "/dashboard/stock/recipes", label: "Món" },
    { key: "preps", href: "/dashboard/stock/recipes?view=preps", label: "Bán thành phẩm" },
    ...(owner ? [{ key: "costs", href: "/dashboard/stock/recipes/costs", label: "Phân tích giá vốn" }] : []),
  ];
  return (
    <div className="fi-chips st-chips" role="group" aria-label="Công thức">
      {views.map((view) => <Link key={view.key} className="fi-chip" href={view.href} aria-current={view.key === active ? "true" : undefined}>{view.label}</Link>)}
    </div>
  );
}

/** A saved recipe as a table: quantity, waste, what is costed, and (owner) the money. */
export function RecipeLinesTable({ lines, canSeeCost, total, missing, totalLabel }: {
  lines: RecipeLine[]; canSeeCost: boolean; total: number | null; missing: number; totalLabel: string;
}) {
  return (
    <div className="fi-table-wrap"><table className="fi-table st-recipe-table">
      <thead><tr><th>Nguyên liệu</th><th className="is-num">Định lượng</th><th className="is-num">Hao hụt</th><th className="is-num">Tính vào giá vốn</th>
        {canSeeCost && <><th className="is-num">Đơn giá</th><th className="is-num">Thành tiền</th></>}</tr></thead>
      <tbody>{lines.map((line) => (
        <tr key={line.line_no}>
          <td>{line.prep_id ? <Link className="fi-link" href={`/dashboard/stock/recipes/preps/${line.prep_id}`}>{line.name}</Link>
            : <Link className="fi-link" href={`/dashboard/stock/ingredients/${line.ingredient_id}`}>{line.name}</Link>}
            <small>{line.prep_id ? "Bán thành phẩm" : line.code}{line.inactive ? " · ngừng dùng" : ""}</small></td>
          <td className="is-num">{formatQuantity(line.quantity)} {line.unit}</td>
          <td className="is-num">{Number(line.waste_pct) ? `${formatQuantity(line.waste_pct)}%` : "—"}</td>
          <td className="is-num">{formatQuantity(withWaste(Number(line.quantity), Number(line.waste_pct)))} {line.unit}</td>
          {canSeeCost && <>
            <td className="is-num">{line.unit_cost === null ? <span className="st-diff-minus">Chưa có giá</span>
              : <>{formatUnitCost(Number(line.unit_cost), line.unit)}<small>{costSourceLabel(line.cost_source)}</small></>}</td>
            <td className="is-num">{line.cost === null ? "—" : <Money value={Math.round(Number(line.cost))} />}</td>
          </>}
        </tr>
      ))}</tbody>
      {canSeeCost && <tfoot><tr><th colSpan={5}>{totalLabel}</th>
        <td className="is-num"><b>{missing > 0 || total === null ? <span className="st-diff-minus">Thiếu giá</span> : <Money value={Math.round(total)} />}</b></td></tr></tfoot>}
    </table></div>
  );
}

/** The saved versions, newest first; each opens to its lines. */
export function RecipeVersions({ versions, current }: { versions: RecipeVersion[]; current: number }) {
  if (!versions.length) return <p className="fi-note">Chưa có phiên bản nào.</p>;
  return (
    <ul className="st-versions">
      {versions.map((version) => (
        <li key={version.version}>
          <details>
            <summary>
              <b>Phiên bản {version.version}</b>{version.version === current && <span className="fi-tag">Đang dùng</span>}
              <span>{version.created_by_name ?? "—"} · {formatTime(version.created_at)} · {version.lines.length} nguyên liệu</span>
            </summary>
            <ul className="st-version-lines">
              {version.lines.map((line, index) => (
                <li key={index}>{line.name}: {formatQuantity(line.quantity)} {line.unit}{Number(line.waste_pct) ? ` (hao hụt ${formatQuantity(line.waste_pct)}%)` : ""}</li>
              ))}
            </ul>
            {version.note && <p className="fi-note">{version.note}</p>}
          </details>
        </li>
      ))}
    </ul>
  );
}
