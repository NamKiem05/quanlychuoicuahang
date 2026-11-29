import Link from "next/link";
import { signOut } from "@/app/(merchant)/dashboard/actions";
import "./access-denied.css";

type Props = { brand: string; account: string; inactive: boolean; supportHref?: string };

export default function AccessDenied({ brand, account, inactive, supportHref }: Props) {
  return <div className="admin-denied">
    <header>
      <div className="brand">
        <svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#60a5fa"/><stop offset="1" stopColor="#1d4ed8"/></linearGradient></defs><path d="M6 36C4 20 14 6 36 4c1 18-8 30-26 32z" fill="url(#lg)"/><path d="M8 34C16 24 22 18 30 12" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round"/></svg>
        {brand}
      </div>
      <div className="user">
        <div className="av"><svg width="18" height="18" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/></svg></div>
        <span className="nm">{account}</span>
        <form action={signOut}><button type="submit">Đăng xuất</button></form>
      </div>
    </header>
    
    <main>
      <svg className="art" viewBox="0 0 400 270" role="img" aria-label="Khiên bảo vệ có ổ khóa và dấu cấm">
        <defs>
          <linearGradient id="sh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7fb0ff"/><stop offset="1" stopColor="#2f6bff"/></linearGradient>
          <linearGradient id="rd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff7a6b"/><stop offset="1" stopColor="#ef3b3b"/></linearGradient>
          <linearGradient id="gl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#93b8ff" stopOpacity="0"/><stop offset=".5" stopColor="#6c9bff"/><stop offset="1" stopColor="#93b8ff" stopOpacity="0"/></linearGradient>
          <clipPath id="rh"><rect x="200" y="0" width="120" height="270"/></clipPath>
        </defs>
        <ellipse cx="200" cy="150" rx="190" ry="105" fill="#dfeaff" opacity=".7"/>
        <circle cx="70" cy="75" r="6" fill="#8fb4ff"/><circle cx="85" cy="200" r="7" fill="#4f86ff"/><circle cx="335" cy="45" r="4" fill="#a9c4ff"/>
        <path id="shp" d="M200 24C168 42 130 46 106 48V118C106 168 150 204 200 232C250 204 294 168 294 118V48C270 46 232 42 200 24Z" fill="url(#sh)"/>
        <use href="#shp" clipPath="url(#rh)" fill="#1d4ed8" opacity=".55"/>
        <rect x="171" y="112" width="58" height="48" rx="9" fill="#fff"/>
        <path d="M181 112V100a19 19 0 0 1 38 0v12" fill="none" stroke="#fff" strokeWidth="9"/>
        <circle cx="200" cy="131" r="6.5" fill="#3b6ee8"/><rect x="197" y="133" width="6" height="14" rx="3" fill="#3b6ee8"/>
        <circle cx="262" cy="172" r="30" fill="url(#rd)"/><rect x="244" y="167" width="36" height="10" rx="5" fill="#fff"/>
        <path d="M30 238Q200 224 370 238" stroke="url(#gl)" strokeWidth="3" fill="none" strokeLinecap="round"/>
      </svg>
    
      <h2>403</h2>
      <h1>Bạn không có quyền truy cập trang này</h1>
      <p className="lead">{inactive ? "Tài khoản quản trị này chưa có quyền truy cập. Hãy liên hệ quản trị viên nền tảng." : `Trang bạn đang cố truy cập thuộc khu vực quản trị hệ thống ${brand} và chỉ dành cho quản trị viên nền tảng.`}</p>
    
      <div className="btns">
        <Link className="btn main" href="/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 12h3v8h5v-6h4v6h5v-8h3z"/></svg>Quay về trang chủ</Link>
        {!inactive && <Link className="btn" href="/dashboard"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16l1.5 5a3 3 0 0 1-3 3.5 3 3 0 0 1-3-1.5 3 3 0 0 1-3 1.5 3 3 0 0 1-3-1.5 3 3 0 0 1-3 1.5A3 3 0 0 1 2.500 9zM5 14.500V21h14v-6.500a5 5 0 0 1-1 .1 5 5 0 0 1-3-1 5 5 0 0 1-3 1 5 5 0 0 1-3-1 5 5 0 0 1-3 1z"/></svg>Quản lý cửa hàng</Link>}
      </div>
    
      <div className="help">
        <span className="i" aria-hidden="true">i</span>
        <div>
          <b>Bạn cần hỗ trợ?</b>
          <p>Nếu bạn cho rằng đây là lỗi, vui lòng liên hệ đội ngũ hỗ trợ của {brand}.</p>
        </div>
        {supportHref && <a href={supportHref}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.500"/><rect x="17" y="14" width="4" height="6" rx="1.500"/></svg>Liên hệ hỗ trợ<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>}
      </div>
    </main>
    
    <footer><span>{brand} &nbsp;•&nbsp; Nền tảng thương mại điện tử thế hệ mới</span></footer>
  </div>;
}
