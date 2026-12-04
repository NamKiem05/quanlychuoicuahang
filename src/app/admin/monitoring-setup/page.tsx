import Link from 'next/link';
import { connection } from 'next/server';
import { requirePlatformPermission } from '@/lib/platform-account';
import { createClient } from '@/lib/supabase/server';

export default async function MonitoringSetup() {
  await connection();
  await requirePlatformPermission(await createClient(), "system.manage");
  return <main className="admin-content">
    <h1>Giám sát hệ thống cần cập nhật database</h1>
    <p>Supabase chưa cung cấp hàm kiểm tra quyền <code>monitor_can_read</code>. Kiểm tra migration <code>202611260002_system_monitoring.sql</code> trên project Test và trạng thái schema cache của PostgREST.</p>
    <Link href="/admin/monitoring">Kiểm tra lại</Link>
  </main>;
}
