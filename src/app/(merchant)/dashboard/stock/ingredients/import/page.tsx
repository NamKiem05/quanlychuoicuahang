import type { Metadata } from "next";
import { requireStockPage, stockNotices } from "../../stock-data";
import { StockHeader, StockNotice } from "../../stock-ui";
import IngredientImporter from "./ingredient-importer";

export const metadata: Metadata = { title: "Nhập nguyên liệu từ Excel | GrowDesk" };

export default async function ImportIngredientsPage() {
  const access = await requireStockPage("/dashboard/stock/ingredients/import");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  return (
    <main className="admin-content fi-page">
      <StockHeader title="Nhập nguyên liệu từ Excel" active="/dashboard/stock/ingredients" back={{ href: "/dashboard/stock/ingredients", label: "Nguyên liệu" }}
        description="Thêm nhiều nguyên liệu cùng lúc từ file .xlsx hoặc .csv. Bạn xem trước từng dòng rồi mới xác nhận." />
      <IngredientImporter storeId={access.store.id} />
    </main>
  );
}
