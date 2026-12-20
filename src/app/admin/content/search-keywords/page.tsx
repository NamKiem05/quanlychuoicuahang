import Link from "next/link";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import Editor from "./editor";
import "../content.css";
import "./keywords.css";

async function admin() {
  const client = await createClient();
  await requirePlatformPermission(client, "content.manage");
  return client;
}

async function save(id: string | null, _previous: string, form: FormData) {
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
  return (
    <main className="admin-content content-page keyword-board">
      <Link href="/admin/content/mobile-home">← Trang chủ app</Link>
      <h1 className="admin-page-title">Từ khóa tìm kiếm</h1>
      <p>
        Khi khách nhập đúng từ khóa, app tìm thêm các món có tên chứa một trong
        các cụm từ liên quan. Khách có thể viết liền hoặc không dấu.
      </p>
      {error ? (
        <p role="alert">Không tải được bộ từ khóa.</p>
      ) : (
        <>
          <Editor action={save.bind(null, null)} />
          <h2>
            Đang bật {data.filter((row) => row.enabled).length}/{data.length}{" "}
            nhóm
          </h2>
          {data.map((row) => (
            <Editor key={row.id} row={row} action={save.bind(null, row.id)} />
          ))}
        </>
      )}
    </main>
  );
}
