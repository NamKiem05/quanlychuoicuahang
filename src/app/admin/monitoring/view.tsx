import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { requirePlatformAdminAccess } from '@/lib/platform-account';
import { createClient } from '@/lib/supabase/server';
import { monitoringReader } from '@/lib/monitoring/authorize';
import type { Section } from '@/lib/monitoring/menu';
import MonitoringOverview from './overview';
import InfrastructurePage from './infrastructure-page';
import DatabasePage from './database-page';
import ApiPage from './api-page';
import ServicesPage from './services-page';
import ErrorsPage from './errors-page';
import JobsPage from './jobs-page';
import SecurityPage from './security-page';
import PlatformPage from './platform-page';
import AlertsPage from './alerts-page';

/*
 * Entry point of the System monitoring pages: checks access, reads the shared filters and renders
 * the page of the section. Each page has its own layout (header, filters, status, charts, tables).
 */
export type Filters = { hours?: string; q?: string; page?: string; status?: string };
const periods = [1, 6, 24, 168, 720];

export async function MonitorPage({ section, filters }: { section: Section; filters: Filters }) {
  await connection();
  const client = await createClient();
  const overviewAdmin = section === 'overview' ? client.rpc('is_platform_admin').then(({ data }) => data === true) : null;
  await monitoringReader(client);
  // Business data, audit logs and alert settings: full platform admins only.
  if (['security', 'platform', 'alerts'].includes(section)) await requirePlatformAdminAccess(client);
  if (overviewAdmin && !await overviewAdmin) redirect('/admin/monitoring/api');

  const hours = periods.includes(Number(filters.hours)) ? Number(filters.hours) : 24;
  const q = typeof filters.q === 'string' ? filters.q.trim().slice(0, 100) : '';
  const page = Math.min(10000, Math.max(1, Math.trunc(Number(filters.page) || 1)));

  switch (section) {
    case 'overview': return <MonitoringOverview hours={hours} q={q} />;
    case 'infrastructure': return <InfrastructurePage hours={hours} />;
    case 'database': return <DatabasePage hours={hours} q={q} />;
    case 'api': return <ApiPage hours={hours} q={q} />;
    case 'services': return <ServicesPage hours={hours} page={page} />;
    case 'errors': return <ErrorsPage hours={hours} q={q} page={page} status={typeof filters.status === 'string' ? filters.status : ''} />;
    case 'jobs': return <JobsPage hours={hours} page={page} />;
    case 'security': return <SecurityPage hours={hours} />;
    case 'platform': return <PlatformPage hours={hours} />;
    case 'alerts': return <AlertsPage hours={hours} />;
  }
}
