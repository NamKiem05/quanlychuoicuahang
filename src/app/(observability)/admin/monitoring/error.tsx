'use client';
export default function ErrorPanel({reset}:{reset:()=>void}){return <main className="admin-content" role="alert"><h2>Chưa đọc được dữ liệu giám sát</h2><p>Kiểm tra kết nối Supabase và migration của môi trường hiện tại.</p><button onClick={reset}>Thử lại</button></main>}
