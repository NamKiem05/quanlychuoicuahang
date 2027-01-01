import { notFound } from 'next/navigation';
import { sections, type Section } from '@/lib/monitoring/menu';
import { MonitorPage, type Filters } from '@/app/admin/monitoring/view';
export default async function Page({params,searchParams}:{params:Promise<{section:string}>;searchParams:Promise<Filters>}) {
 const {section}=await params;
 if(!Object.hasOwn(sections,section)) notFound();
 return <MonitorPage section={section as Section} filters={await searchParams}/>;
}
