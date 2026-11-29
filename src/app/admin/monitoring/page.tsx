import './monitoring.css';
import { MonitorPage, type Filters } from '@/app/admin/monitoring/view';
export const metadata = { title: 'Giám sát hệ thống | Quản trị' };
export default async function Page({searchParams}:{searchParams:Promise<Filters>}) {
 return <MonitorPage section="overview" filters={await searchParams}/>;
}
