'use client';
export default function ErrorPanel({reset}:{reset:()=>void}){
 return <main className="admin-content ui-page" role="alert">
  <header className="ui-page-head"><div><h1>Chưa đọc được dữ liệu giám sát</h1><p className="ui-page-meta">Kiểm tra kết nối Supabase và migration của môi trường hiện tại.</p></div></header>
  <div><button type="button" className="ui-btn ui-btn-primary" onClick={reset}>Thử lại</button></div>
 </main>;
}
