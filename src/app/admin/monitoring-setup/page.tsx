import Link from 'next/link';
import { connection } from 'next/server';
import { requirePlatformPermission } from '@/lib/platform-account';
import { createClient } from '@/lib/supabase/server';

export default async function MonitoringSetup() {
  await connection();
  await requirePlatformPermission(await createClient(), "system.manage");
  return <main className="admin-content ui-page">
    <header className="ui-page-head"><h1>Giám sát hệ thống cần cập nhật cơ sở dữ liệu</h1></header>
    <p className="ui-note">Supabase chưa cung cấp hàm kiểm tra quyền <code>monitor_can_read</code>. Kiểm tra migration <code>202611260002_system_monitoring.sql</code> trên project Test và trạng thái schema cache của PostgREST.</p>
    <div><Link className="ui-btn ui-btn-primary" href="/admin/monitoring">Kiểm tra lại</Link></div>
  </main>;
}
