import type {getMerchantContext} from '../data';
type Context=Awaited<ReturnType<typeof getMerchantContext>>;
export async function loadPreview(supabase:Context['supabase'],store:NonNullable<Context['store']>){
  const preview = await Promise.all([
    supabase.from("stores").select("name,description,phone,address").eq("id", store.id).single(),
    supabase.from("products").select("id,name,price:price_vnd,image:image_url").eq("store_id", store.id).eq("status","active").order("created_at",{ascending:false}).limit(24),
    supabase.from("categories").select("id,name").eq("store_id",store.id).eq("is_active",true).order("sort_order").limit(24),
    supabase.from("reviews").select("id,displayName:display_name,rating,body").eq("store_id",store.id).eq("status","published").order("created_at",{ascending:false}).limit(24),
  ]);
  const storePreview = {
    store: preview[0].data ?? { name: store.name, phone: store.phone, address: store.address, description: null },
    products: (preview[1].data ?? []).map(product => ({ ...product, image: product.image ?? "" })),
    categories: preview[2].data ?? [],
    reviews: preview[3].data ?? [],
  };
 return {storePreview,error:preview.some(r=>r.error)};
}
