import {themeBlocks} from '@/lib/theme-pages';
import {ConfirmThemeChange} from './confirm-change';
import {loadPreview} from './preview-data';
import {storeThemeMenu,hasThemePermission,type StoreThemeSection} from '@/lib/store-theme-menu';
import {compareThemeSnapshots} from '@/lib/theme-version-management';
import Link from "next/link";
import SidebarIcon from "@/components/ui/sidebar-icon";
import ThemeCover from "@/components/ui/theme-cover";
import { redirect } from "next/navigation";
import BankTransferQr from "@/components/retail/bank-transfer-qr";
import ThemeBuilder from "@/components/ui/theme-builder";
import { getPlatformBankAccount } from "@/lib/merchant-billing";
import { readThemeManifest, themeFamilies, type ThemeProduct } from "@/lib/theme-studio";
import { getMerchantContext } from "../data";
import { autosaveStoreTheme, manageStoreTheme } from "./actions";
import "../../../admin/themes/themes.css";
import "./merchant-forms.css";
import Toast from '@/components/ui/toast';

const messages: Record<string,string> = {
  invalid: "Thông tin chưa hợp lệ hoặc cửa hàng đã thay đổi.", failed: "Chưa thực hiện được. Hãy kiểm tra trạng thái giao diện và giấy phép.",
  conflict: "Bản nháp hoặc giao diện đang dùng đã thay đổi. Hãy thử lại.", pending: "Đã tạo đơn chờ chuyển khoản.",
  claimed: "Giao diện đã có trong thư viện. Bạn có thể kích hoạt.", saved: "Đã lưu bản nháp riêng của cửa hàng.",
  updated: "Đã cập nhật giao diện đang hiển thị.",
  incompatible_version: "Phiên bản đích xung đột với ngành hàng hoặc cấu hình tùy chỉnh. Website vẫn dùng phiên bản trước.",
};
const money = (amount:number) => `${amount.toLocaleString("vi-VN")} ₫`;
const formatTime=(time:string)=>new Date(time).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
const eventLabel=(key:string)=>({activated:'Kích hoạt',deactivated:'Ngừng kích hoạt',published:'Xuất bản',version:'Đổi phiên bản gốc',restored:'Khôi phục bản nháp',baseline:'Cấu hình lúc bắt đầu ghi lịch sử'}[key]??key);

export async function MerchantThemes({ section,query }: { section: StoreThemeSection; query:Record<string,string|undefined> }) {
  const {supabase,store,membership,userId} = await getMerchantContext();
  if (!store || !membership) redirect("/dashboard");
  const owner=membership.role==="owner";
  const grants=owner?null:await supabase.from("store_theme_staff_permissions").select("permissions").eq("store_id",store.id).eq("user_id",userId).maybeSingle();
  const allowed=(key:string)=>hasThemePermission(owner?null:grants?.data?.permissions??[],key);
  const item=storeThemeMenu.find(entry=>entry.slug===section)!;
  if(!allowed(item.permission))redirect("/dashboard");
  const editing=["studio","pages","settings"].includes(section);
  const [list,state,orders,availability] = await Promise.all([
    supabase.rpc("list_store_themes",{shop:store.id}),
    supabase.from("storefront_store_theme").select("theme_id,version_id,draft,published,revision,activated_at,published_at,updated_at,updated_by").eq("store_id",store.id).eq("is_active",true).maybeSingle(),
    section!=="licenses" ? Promise.resolve({data:null,error:null}) : supabase.from("storefront_theme_purchases").select("id,transfer_code,amount_vnd,created_at,confirmed_at").eq("store_id",store.id).order("created_at", { ascending: false }).limit(30),
    supabase.rpc("theme_component_availability"),
  ]);
  if(state.error || list.error) return <main className="admin-content themes-page"><h1>{item.label}</h1><p role="alert">Chưa tải được dữ liệu giao diện của cửa hàng. Kiểm tra kết nối và migration 202611270001_merchant_theme_management.sql trên môi trường Test.</p></main>;
  const items = (list.data ?? []) as ThemeProduct[];
  const existing = state.data;
  const versions = existing ? await supabase.rpc("list_licensed_theme_versions", { shop: store.id, theme: existing.theme_id }) : null;
  const availableVersions = (versions?.data ?? []) as { id: string; version: string }[];
  const active = items.find(item => item.id === existing?.theme_id && item.licensed);
  const draft = readThemeManifest(existing?.draft) ?? readThemeManifest(existing?.published) ?? readThemeManifest(active?.manifest);
  const preview=active && draft && (editing || section==='active')?await loadPreview(supabase,store):null;
  const storePreview=preview?.storePreview;
  const historyPage=Math.max(1,Math.min(10000,Math.floor(Number(query.page)||1)));
  const offset=(historyPage-1)*20;
  const history=section==="versions" ? await supabase.from("store_theme_config_history").select("id,theme_id,version_id,revision,event,actor,note,created_at").eq("store_id",store.id).order("id",{ascending:false}).range(offset,offset+20) : null;
  const licenses=section==="licenses"?await supabase.rpc("store_theme_license_details",{shop:store.id}):null;
  const licenseRows=Array.isArray(licenses?.data)?licenses.data as {theme_id:string;version_id:string;theme_name:string;version:string;granted_at:string;revoked_at:string|null;purchase_id:string|null;purchased_at:string|null;activated_at:string|null;active:boolean}[]:[];
  const published=readThemeManifest(existing?.published)??readThemeManifest(active?.manifest);
  const differences=published && draft ? compareThemeSnapshots({manifest:published,metadata:{}},{manifest:draft,metadata:{}}).filter(row=>row.state!=="unchanged"):[];
  const lastActivity=section==="overview" && allowed("versions") ? await supabase.from("store_theme_config_history").select("event,created_at").eq("store_id",store.id).order("id",{ascending:false}).limit(1).maybeSingle():null;
  const bank = getPlatformBankAccount();
  const term=typeof query.q==="string"?query.q.trim().toLocaleLowerCase("vi"):"";
  const filtered = items.filter(item => item.name.toLocaleLowerCase("vi").includes(term) && (!query.family || (item.primary_family === query.family || item.compatible_families.includes(query.family)))
    && (query.price !== "free" || item.price_vnd === 0) && (query.price !== "paid" || item.price_vnd > 0));
  if (query.order === "price") filtered.sort((a,b) => a.price_vnd-b.price_vnd);
  if (query.order === "popular") filtered.sort((a,b) => b.purchases-a.purchases);
  return <main className="admin-content themes-page" data-merchant-theme-workspace>
    <header className="themes-heading"><span className="theme-heading-icon"><SidebarIcon name="appearance" /></span><div><h1 className="admin-page-title">{item.label}</h1><p>Giao diện phù hợp với ngành hàng của {store.name}.</p></div><Link className="theme-primary" href={`/${store.slug}`}>Xem website <span aria-hidden="true">↗</span></Link></header>
    {typeof query.message === "string" && Object.hasOwn(messages,query.message) && <Toast message={messages[query.message]} variant={["failed", "invalid", "conflict"].includes(query.message) ? "error" : "success"} />}

    <nav className="theme-studio-tools" aria-label="Đường dẫn"><Link href="/dashboard">Cửa hàng</Link> / <Link href="/dashboard/themes">Quản lý giao diện</Link> / {item.label}</nav>
    {section==="overview" && <section className="themes-create">
      {active && <ThemeCover image={active.preview_url} family={active.primary_family}/>}
      <h2>{active?.name??"Giao diện mặc định của cửa hàng"}</h2>
      {active && <p>Phiên bản gốc {active.version} · Giấy phép có hiệu lực</p>}
      {existing && <p>Kích hoạt: {existing.activated_at?formatTime(existing.activated_at):"Chưa có mốc lịch sử"} · Cập nhật gần nhất: {formatTime(existing.updated_at)}</p>}<dl className="merchant-theme-stats"><dt>Trang trong bản nháp</dt><dd>{draft?.pages?.length??0}</dd><dt>Trang đang hiển thị</dt><dd>{published?.pages?.filter(v=>v.visible).length??0}</dd><dt>Thay đổi chờ xuất bản</dt><dd>{differences.length}</dd></dl>
      {availableVersions[0] && availableVersions[0].id!==existing?.version_id && <p>Có phiên bản {availableVersions[0].version} để cập nhật.</p>}
      {lastActivity?.data && <p>Hoạt động gần nhất · {formatTime(lastActivity.data.created_at)} · {eventLabel(lastActivity.data.event)}</p>}
      <nav className="theme-studio-tools">{storeThemeMenu.filter(v=>v.slug!=="overview" && allowed(v.permission)).map(v=><Link className="theme-secondary" key={v.slug} href={'/dashboard/themes/'+v.slug}>{v.label}</Link>)}</nav>
    </section>}
    {(editing||section==="active")&&!active&&<p className="themes-empty">Cửa hàng đang dùng giao diện mặc định. <Link href="/dashboard/themes/marketplace">Mở kho giao diện</Link></p>}
    {section==="active"&&active&&published&&<section className="themes-create"><h2>{active.name} · v{active.version}</h2><p>Đang kích hoạt · Giấy phép có hiệu lực · {existing?.published?"Đã xuất bản cấu hình cửa hàng":"Đang dùng cấu hình của bản phát hành"}</p><ThemeBuilder initial={published} readOnly family={active.primary_family} storePreview={storePreview??undefined}/></section>}
    {section==="versions" && <section className="themes-create"><h2>Phiên bản cấu hình của {store.name}</h2>
      {history?.error?<p role="alert">Chưa đọc được lịch sử cấu hình. Kiểm tra migration quản lý giao diện cửa hàng.</p>:!history?.data?.length?<p>Chưa có phiên bản được ghi nhận.</p>:
      <ul>{history.data.slice(0,20).map(h=><li key={h.id}><strong>#{h.id} · {eventLabel(h.event)}</strong> · {formatTime(h.created_at)} · {items.find(v=>v.id===h.theme_id)?.name??h.theme_id}
        {h.note&&<p>{h.note}</p>}<Link href={`/dashboard/themes/preview?theme=${h.theme_id}&snapshot=${h.id}`}> Xem cấu hình </Link>{h.actor&&<small> · Người thực hiện {h.actor}</small>}
        {existing&&existing.theme_id===h.theme_id&&<form action={manageStoreTheme} className="theme-studio-tools">
        <input type="hidden" name="store" value={store.id}/><input type="hidden" name="theme" value={h.theme_id}/><input type="hidden" name="revision" value={existing.revision}/><input type="hidden" name="snapshot" value={h.id}/>
        <ConfirmThemeChange operation="restore" label="Khôi phục vào bản nháp" description="Thay bản nháp hiện tại bằng cấu hình đã chọn. Bạn có thể xem trước rồi xuất bản."/></form>}</li>)}</ul>}
        <nav>{historyPage>1&&<Link href={'?page='+(historyPage-1)}>Trang trước </Link>}{(history?.data?.length??0)>20&&<Link href={'?page='+(historyPage+1)}>Trang sau</Link>}</nav></section>}
    {section==="licenses" && <section className="themes-create"><h2>Giấy phép của {store.name}</h2>{licenses?.error?<p role="alert">Chưa đọc được giấy phép.</p>:licenseRows.length?<ul>{licenseRows.map(l=><li key={l.theme_id}><strong>{l.theme_name} · v{l.version}</strong> · {l.purchase_id?'Đã mua':'Được cấp'} · {l.revoked_at?'Đã thu hồi':'Có hiệu lực'} · Cấp ngày {formatTime(l.granted_at)}<p>{l.purchased_at&&"Ngày mua "+formatTime(l.purchased_at)+" · "}{l.activated_at&&"Kích hoạt "+formatTime(l.activated_at)+" · "}Quyền sử dụng cho cửa hàng {store.name}.</p><p>Mã tham chiếu {store.id} / {l.theme_id}</p></li>)}</ul>:<p>Cửa hàng chưa có giấy phép.</p>}</section>}
    {section==="marketplace" && <section className="theme-catalog" aria-label="Danh mục giao diện">
    <header className="theme-section-heading"><h2>Giao diện phù hợp</h2>{!list.error && <span>{filtered.length.toLocaleString("vi-VN")} giao diện</span>}</header>
    <form className="themes-filters" method="get">
      <label>Tìm theo tên<input name="q" defaultValue={term} maxLength={100}/></label><label>Ngành hàng<select name="family" defaultValue={query.family}><option value="">Tất cả</option>{Object.entries(themeFamilies).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Giá<select name="price" defaultValue={query.price}><option value="">Tất cả</option><option value="free">Miễn phí</option><option value="paid">Trả phí</option></select></label>
      <label>Sắp xếp<select name="order" defaultValue={query.order}><option value="">Mới nhất</option><option value="price">Giá thấp trước</option><option value="popular">Nhiều lượt mua</option></select></label><button>Tìm</button>
    </form>
    {filtered.length ? <div className="themes-grid">{filtered.map(item => <article className="theme-card" key={item.id}>
      <ThemeCover image={item.preview_url} family={item.primary_family} />
      <div className="theme-card-body"><div className="theme-card-heading"><h2>{item.name}</h2><span className="theme-badge" data-status={item.price_vnd ? "premium" : "published"}>{item.price_vnd ? money(item.price_vnd) : "Miễn phí"}</span></div><p>{themeFamilies[item.primary_family]} · v{item.version}</p><p>{item.description}</p><details><summary>Chi tiết và khả năng tương thích</summary><p>{item.compatible_families.map(f=>themeFamilies[f as keyof typeof themeFamilies]??f).join(", ")}</p><ul>{[...new Set(item.manifest.pages?.flatMap(p=>p.blocks.map(b=>themeBlocks[b.kind]?.label)).filter(Boolean)??[])].map(label=><li key={label}>{label}</li>)}</ul></details>
        <Link className="theme-secondary" href={`/dashboard/themes/preview?theme=${item.id}`}>Xem demo <span aria-hidden="true">→</span></Link>
        {!allowed("install") ? null : item.purchase_id && item.purchase_amount && item.transfer_code ? <details className="theme-edit"><summary>Chờ thanh toán · {item.transfer_code}</summary>
          <p>Chuyển đúng số tiền và nội dung. Giấy phép được cấp sau khi Admin đối chiếu sao kê.</p>
          {bank ? <BankTransferQr details={{ ...bank, amount:item.purchase_amount, reference:item.transfer_code }} /> : <p>Thông tin tài khoản thanh toán hiện chưa sẵn sàng.</p>}
        </details> : <form action={manageStoreTheme} className="theme-studio-tools">
          <input type="hidden" name="store" value={store.id} /><input type="hidden" name="theme" value={item.id} /><input type="hidden" name="release" value={item.release_id} />
          {active?.id === item.id ? <span>Đang sử dụng</span>
            : item.licensed ? <ConfirmThemeChange primary operation="activate" label="Kích hoạt" description={`Đưa ${item.name} lên website của ${store.name}. Cấu hình của mẫu đang sử dụng sẽ được lưu lại.`}/> : <button className="theme-primary" disabled={item.price_vnd>0&&!bank} name="operation" value="claim">{item.price_vnd?"Tạo đơn mua":"Thêm vào thư viện"}</button>}
        </form>}
      </div>
    </article>)}</div> : !list.error && <p className="themes-empty">Chưa có giao diện tương thích với bộ lọc này.</p>}
    </section>}
    {section==="active" && existing && <section className="themes-create"><h2>Phiên bản và kích hoạt</h2>
      {availableVersions.length > 0 && <form action={manageStoreTheme} className="theme-form">
        <input type="hidden" name="store" value={store.id} /><input type="hidden" name="theme" value={existing.theme_id} /><input type="hidden" name="revision" value={existing.revision} />
        <label>Phiên bản<select name="release" defaultValue={existing.version_id}>{availableVersions.map(release => <option key={release.id} value={release.id}>{release.version}{release.id === existing.version_id ? " · Đang dùng" : ""}</option>)}</select></label>
        <ConfirmThemeChange primary operation="version" label="Áp dụng phiên bản" disabled={!allowed("install")} description="Áp dụng phiên bản gốc đã chọn cho website và hợp nhất các tùy chỉnh tương thích."/>
        <p>Có thể chọn phiên bản cũ để quay lại. Hệ thống giữ các tùy chỉnh hợp nhất được và dừng nếu có xung đột.</p>
      </form>}
      <form action={manageStoreTheme} className="theme-form">
        <input type="hidden" name="store" value={store.id} /><input type="hidden" name="theme" value={existing.theme_id} /><input type="hidden" name="revision" value={existing.revision} />
        <ConfirmThemeChange operation="deactivate" label="Ngừng kích hoạt" disabled={!allowed("install")} description="Website sẽ trở về giao diện trước khi áp dụng mẫu."/>
      </form>
    </section>}
    {editing && active && existing && draft && <section className="themes-create"><h2>Tùy chỉnh {active.name}</h2>
      <form action={manageStoreTheme} key={`${active.id}:${existing.revision}`} className="theme-form">
        <input type="hidden" name="store" value={store.id} /><input type="hidden" name="theme" value={active.id} /><input type="hidden" name="revision" data-theme-revision defaultValue={existing.revision} />
        {preview?.error && <p role="alert">Một phần dữ liệu xem trước chưa tải được.</p>}
        <ThemeBuilder workspaceMode={section==="pages"?"pages":section==="settings"?"home":undefined} storePreview={storePreview ?? undefined} initial={draft} family={active.primary_family} disabledComponents={availability.data?.disabled}
          deprecatedComponents={availability.data?.deprecated} autosave={{ id: active.id, revision: existing.revision, save: autosaveStoreTheme.bind(null, store.id) }} />
        <button className="theme-primary" name="operation" value="draft">Lưu bản nháp</button>
      </form>

      <form action={manageStoreTheme} className="theme-form">
        <input type="hidden" name="store" value={store.id} /><input type="hidden" name="theme" value={active.id} /><input type="hidden" name="revision" data-theme-revision defaultValue={existing.revision} />
        <ConfirmThemeChange operation="reset" label="Đặt lại theo phiên bản gốc" disabled={!allowed("publish")} description="Đặt lại bản nháp và giao diện đang hiển thị theo phiên bản gốc của mẫu."/>
      </form>
      <Link href="/dashboard/appearance">Quản lý logo và ảnh bìa</Link> · <Link href="/dashboard/store">Tên và thông tin cửa hàng</Link>
    </section>}
    {(editing||section==="active")&&active&&existing&&allowed("publish")&&<section className="themes-create"><h2>Xuất bản cấu hình</h2><Link href={`/dashboard/themes/preview?theme=${active.id}&draft=1`}>Xem trước bản nháp đã lưu</Link>
      <form action={manageStoreTheme} className="theme-form">
        <input type="hidden" name="store" value={store.id} /><input type="hidden" name="theme" value={active.id} /><input type="hidden" name="revision" data-theme-revision defaultValue={existing.revision} />
        <label>Ghi chú xuất bản <small>Không bắt buộc</small><textarea name="note" rows={3} maxLength={500} placeholder="Ví dụ: Cập nhật màu thương hiệu và bố cục trang chủ"/></label>
        <ConfirmThemeChange primary operation="publish" label="Xuất bản giao diện" disabled={!existing.draft} description={`Khách truy cập ${store.name} sẽ thấy bản nháp đã lưu. Một bản cấu hình được ghi vào lịch sử.`}/>
      </form>
    </section>}
    {orders.error&&<p role="alert">Chưa tải được lịch sử giao dịch.</p>}
    {orders.data?.length ? <details className="themes-create"><summary>Lịch sử mua giao diện · 30 đơn gần nhất</summary>
      <ul>{orders.data.map(order => <li key={order.id}>{order.transfer_code} · {money(order.amount_vnd)} · {order.confirmed_at ? "Đã xác nhận" : "Chờ đối soát"}</li>)}</ul>
    </details> : null}
  </main>;
}
