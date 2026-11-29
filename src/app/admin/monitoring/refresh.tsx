'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
export default function Refresh() {
 const router = useRouter();
 const [enabled,setEnabled] = useState(false);
 useEffect(() => {
  if (!enabled) return;
  const timer=setInterval(()=>{if(document.visibilityState==='visible') router.refresh()},60000);
  return ()=>clearInterval(timer);
 },[enabled,router]);
 return <label><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> Tự làm mới mỗi phút</label>;
}
