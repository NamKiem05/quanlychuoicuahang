import { requireFeature } from "@/lib/mvp-features";
import {loadPreview} from '../preview-data';
import {compareThemeSnapshots} from '@/lib/theme-version-management';
import Link from "next/link";
import { notFound } from "next/navigation";
import ThemeBuilder from "@/components/ui/theme-builder";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { readThemeManifest, themeIdPattern, type ThemeProduct } from "@/lib/theme-studio";
import { requireDashboardPage } from "../../data";
import "../../../../admin/themes/themes.css";

export default async function Preview({ searchParams }: { searchParams: Promise<{theme?:string;draft?:string;snapshot?:string}> }) {
  requireFeature("themeStudio");
  const [{supabase,store,membership},query] = await Promise.all([requireDashboardPage("/dashboard/themes"),searchParams]);
  if (!store || !membership || typeof query.theme !== "string" || !themeIdPattern.test(query.theme)) notFound();
  const { data, error } = await supabase.rpc("list_store_themes", {shop:store.id});
  const item = (data as ThemeProduct[] | null)?.find(theme => theme.id === query.theme);
  let source:unknown=item?.manifest;
  if(query.snapshot){
    if(!/^\d{1,18}$/.test(query.snapshot))notFound();
    const {data:record,error:historyError}=await supabase.from("store_theme_config_history").select("manifest").eq("store_id",store.id).eq("theme_id",query.theme).eq("id",query.snapshot).maybeSingle();
    if(historyError||!record)notFound();
    source=record.manifest;
  }else if(query.draft==="1"){
    const {data:installation,error:draftError}=await supabase.from("storefront_store_theme").select("draft,published").eq("store_id",store.id).eq("theme_id",query.theme).eq("is_active",true).maybeSingle();
    if(draftError||!installation)notFound();
    source=installation.draft??installation.published??item?.manifest;
  }
  const manifest = readThemeManifest(source);
  if (error || (!query.snapshot && !item) || !manifest) notFound();
  const preview=await loadPreview(supabase,store);
  const installation=query.snapshot?await supabase.from("storefront_store_theme").select("published,draft").eq("store_id",store.id).eq("theme_id",query.theme).maybeSingle():null;
  const current=readThemeManifest(installation?.data?.draft??installation?.data?.published??item?.manifest);
  const changes=query.snapshot&&current?compareThemeSnapshots({manifest:current,metadata:{}},{manifest,metadata:{}}).filter(v=>v.state!=="unchanged"):null;
  return <main className="admin-content themes-page">
    <header className="themes-heading"><span className="theme-heading-icon"><SidebarIcon name="appearance" /></span><div><h1 className="admin-page-title">{item?.name??"Cấu hình đã lưu"}</h1><p>{query.snapshot?"Bản cấu hình #"+query.snapshot:query.draft==="1"?"Bản nháp đã lưu":"Phiên bản "+item?.version} · Xem trước với dữ liệu cửa hàng</p></div><Link className="theme-primary" href="/dashboard/themes/marketplace">← Thư viện giao diện</Link></header>
    {preview.error&&<p role="alert">Chưa tải đủ dữ liệu cửa hàng để xem trước.</p>}
    {changes&&<details className="themes-create"><summary>So sánh với bản nháp hiện tại · {changes.length} thay đổi</summary><ul>{changes.map((v,i)=><li key={i}>{v.area} · {v.label} · {v.state}</li>)}</ul></details>}
    <section className="themes-create"><ThemeBuilder initial={manifest} storePreview={preview.storePreview} family={item?.primary_family} readOnly /></section>
  </main>;
}
