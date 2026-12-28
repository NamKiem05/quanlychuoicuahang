import type { ReactNode } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import AdminLayout from '@/app/admin/layout';
import { createClient } from '@/lib/supabase/server';
import { monitoringReader } from '@/lib/monitoring/authorize';
import { myPlatformPermissions } from '@/lib/platform-account';
import { monitoringReaderMenu } from '@/lib/monitoring/menu';
import SessionTimeout from '@/components/ui/session-timeout';

export default async function Layout({children}:{children:ReactNode}) {
 await connection();
 const client=await createClient();
 await monitoringReader(client);
 // Admins and staff with a role get the full admin shell (menu filtered by their permissions); accounts
 // that only hold a monitoring read grant get this minimal shell.
 const permissions=await myPlatformPermissions(client);
 if(permissions.length)return <AdminLayout>{children}</AdminLayout>;
 return <div className="admin-app-shell admin-platform-shell"><aside className="admin-sidebar"><h2>Giám sát hệ thống</h2><nav>{monitoringReaderMenu.map(item=><Link className="admin-sidebar-link" key={item.href} href={item.href}>{item.label}</Link>)}</nav></aside><div className="admin-workspace"><SessionTimeout/>{children}</div></div>;
}

