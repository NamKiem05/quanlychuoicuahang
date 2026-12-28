import Link from "next/link";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import SidebarIcon from "@/components/ui/sidebar-icon";
import KeywordBoard from "./editor";
import "../../admin-list.css";

export const metadata = { title: "Từ khóa tìm kiếm | Quản trị" };

async function admin() {
  const client = await createClient();
  await requirePlatformPermission(client, "content.manage");
  return client;
}

async function save(id: string | null, form: FormData) {
  "use server";
  const client = await admin();
  const keyword = String(form.get("keyword") ?? "").trim();
  const phrases = [
    ...new Set(
      String(form.get("phrases") ?? "")
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].join(", ");
  const row = { keyword, phrases, enabled: form.has("enabled") };
  const table = client.from("menu_keywords");
  const remove = form.get("intent") === "delete";
  if (!remove && (!keyword || !phrases))
    return "Nhập từ khóa và ít nhất một cụm từ liên quan.";
  const operation = id
    ? remove
      ? table.delete().eq("id", id)
      : table.update(row).eq("id", id)
    : table.insert(row);
  const { error } = await operation.select("id").single();
  if (error)
    return error.code === "23505"
      ? "Từ khóa đã tồn tại, kể cả khi viết liền hoặc không dấu."
      : error.code === "23514"
        ? "Từ khóa và nội dung cần ít nhất hai ký tự có nghĩa."
        : "Không lưu được. Hãy tải lại trang và thử lại.";
  revalidatePath("/admin/content/search-keywords");
  return "ok";
}

export default async function Page() {
  const client = await admin();
  const { data, error } = await client
    .from("menu_keywords")
    .select("id,keyword,phrases,enabled")
    .order("keyword");
  const rows = data ?? [];
  return (
    <main className="admin-content ui-page">
      <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/content/mobile-home"><SidebarIcon name="arrowLeft" />Trang chủ app</Link>
      <header className="ui-page-head">
        <div><h1>Từ khóa tìm kiếm</h1><p className="ui-page-meta">Khi khách nhập đúng từ khóa, app tìm thêm các món có tên chứa một trong các cụm từ liên quan. Khách có thể viết liền hoặc không dấu.</p></div>
        {!error && <div className="ui-page-actions"><KeywordBoard view="add" rows={rows} save={save} /></div>}
      </header>
      {error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được bộ từ khóa.</p>
        : <section className="ui-card" aria-labelledby="keywords-title">
          <div className="ui-card-head"><div><h2 id="keywords-title">Nhóm từ khóa</h2></div><span>{rows.filter((row) => row.enabled).length}/{rows.length} nhóm đang bật</span></div>
          {rows.length ? <KeywordBoard view="list" rows={rows} save={save} /> : <div className="ui-empty"><b>Chưa có nhóm từ khóa nào</b><p>Thêm nhóm đầu tiên, ví dụ “Đồ ăn nhanh” gồm gà rán, hamburger, pizza.</p></div>}
        </section>}
    </main>
  );
}
