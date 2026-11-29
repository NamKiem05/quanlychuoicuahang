import type { CSSProperties } from 'react';

export const designColors={primary:'Chủ đạo',secondary:'Phụ',background:'Nền trang',surface:'Nền khối',text:'Văn bản',border:'Viền',accent:'Nhấn',button:'Nút',hover:'Nút khi rê chuột'} as const;
export const designChoices={
 headingFont:['system','serif'],bodyFont:['system','serif'],size:['14','16','18'],weight:['400','500','600'],lineHeight:['1.4','1.6','1.8'],
 buttonRadius:['0','8','24'],buttonPadding:['8','12','16'],header:['normal','sticky'],entrance:['none','fade','rise'],hoverEffect:['none','lift'],scrollEffect:['none','fade'],favicon:['default','logo']
} as const;
export const designLabels={headingFont:'Font tiêu đề',bodyFont:'Font nội dung',size:'Cỡ chữ (px)',weight:'Độ đậm',lineHeight:'Chiều cao dòng',buttonRadius:'Bo góc nút (px)',buttonPadding:'Khoảng đệm nút (px)',header:'Đầu trang',entrance:'Hiệu ứng xuất hiện',hoverEffect:'Hiệu ứng rê chuột',scrollEffect:'Hiệu ứng cuộn',favicon:'Biểu tượng tab'} as const;
export type StoreThemeDesign=Partial<Record<keyof typeof designColors|keyof typeof designChoices,string>>;
export function validDesign(value:unknown):value is StoreThemeDesign {
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([key,v])=>typeof v==='string'&&(Object.hasOwn(designColors,key)?/^#[0-9a-f]{6}$/i.test(v):
 Object.hasOwn(designChoices,key)&&(designChoices[key as keyof typeof designChoices] as readonly string[]).includes(v)));
}
export function designStyle(design?:StoreThemeDesign):CSSProperties {
 const vars:Record<string,string>={};
 for(const [key,v] of Object.entries(design??{})){
  if(!v)continue;
  let css=v;
  if(['size','buttonRadius','buttonPadding'].includes(key))css=v+'px';
  if(key==='headingFont'||key==='bodyFont')css=v==='serif'?'Georgia, serif':'system-ui, sans-serif';
  vars['--gd-'+key]=css;
 }
 return vars as CSSProperties;
}
