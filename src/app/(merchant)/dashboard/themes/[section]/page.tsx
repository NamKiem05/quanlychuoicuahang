import { requireFeature } from "@/lib/mvp-features";
import { notFound } from 'next/navigation';
import { storeThemeMenu } from '@/lib/store-theme-menu';
import { MerchantThemes } from '../merchant-themes';
export default async function Page({params,searchParams}:{params:Promise<{section:string}>;searchParams:Promise<Record<string,string|undefined>>}){
  requireFeature("themeStudio");
 const {section}=await params;
 const item=storeThemeMenu.find(entry=>entry.slug===section);
 if(!item)notFound();
 return <MerchantThemes section={item.slug} query={await searchParams}/>;
}
