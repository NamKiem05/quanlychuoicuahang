"use client";
import { useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import SidebarIcon from "@/components/ui/sidebar-icon";
import RetailVariantPicker, { type RetailVariant } from "@/components/storefront/retail-variant-picker";
import type { StorefrontData, StorefrontProduct, StorefrontReview } from "@/components/storefront/storefront-client";
import { blockAppearanceStyle, productDetailPanels, type ProductDetailAppearance, type ProductDetailPanel } from "@/lib/theme-pages";
import "./retail-product-detail.css";

export type ProductDetailSelection = { active?: ProductDetailPanel; select: (panel: ProductDetailPanel) => void };
type Props = { appearance?: ProductDetailAppearance; previewSelection?: ProductDetailSelection; product:StorefrontProduct; store:Pick<StorefrontData["store"], "delivery_enabled" | "delivery_radius_m" | "bankTransfer" | "phone">; reviews:StorefrontReview[]; related:StorefrontProduct[]; acceptsOrders:boolean; onBack:()=>void; onRelated:(id:string)=>void; onConfirm:(id:string,options:string[],quantity:number,buyNow:boolean,trigger:HTMLButtonElement,variantId?:string)=>string|null };
const money=(value:number)=>`${value.toLocaleString("vi-VN")}₫`;
export default function RetailProductDetail({appearance,previewSelection,product,store,reviews,related,acceptsOrders,onBack,onRelated,onConfirm}:Props) {
  const [variant,setVariant]=useState<RetailVariant | null>(null);const [selected,setSelected]=useState<Record<string,string[]>>({});const [quantity,setQuantity]=useState(1);const [message,setMessage]=useState("");
  // Reviews rate a whole order, not one product, so a live retail product page shows none; the theme editor preview keeps its samples.
  const matched:StorefrontReview[]=previewSelection ? reviews : [], average=matched.length ? matched.reduce((sum,review)=>sum+review.rating,0)/matched.length : null;
  const adjustment=product.optionGroups.flatMap(group=>group.options.filter(option=>(selected[group.id]??[]).includes(option.id))).reduce((sum,option)=>sum+option.price_adjustment_vnd,0);
  const limit=Math.min(20, product.variants?.length ? (variant?.stock ?? 0) : (product.stock_quantity ?? 20));
  function choose(group:StorefrontProduct["optionGroups"][number], id:string) { setSelected(current=>{const values=current[group.id]??[];if(group.selection_mode==="single")return {...current,[group.id]:values.includes(id)&&group.min_selections===0?[]:[id]};if(values.includes(id))return {...current,[group.id]:values.filter(x=>x!==id)};return values.length>=group.max_selections?current:{...current,[group.id]:[...values,id]};});setMessage(""); }
  function submit(buyNow:boolean,trigger:HTMLButtonElement) { if (product.variants?.length && (!variant || variant.stock < quantity)) { setMessage("Hãy chọn biến thể còn đủ hàng."); return; } for(const group of product.optionGroups){const count=selected[group.id]?.length??0;if(count<group.min_selections||count>group.max_selections){setMessage(`Hãy chọn đúng số lựa chọn cho nhóm “${group.name}”.`);return;}}const error=onConfirm(product.id,Object.values(selected).flat(),quantity,buyNow,trigger,variant?.id);setMessage(error ?? (buyNow ? "" : "Đã thêm sản phẩm vào giỏ hàng.")); }
  const gallery = appearance?.gallery;
  const purchase = appearance?.purchase;
  const purchaseStyle = {
    ...blockAppearanceStyle(purchase?.appearance),
    "--detail-title-size": purchase?.titleSize === undefined ? undefined : `${purchase.titleSize}px`,
    "--detail-price-size": purchase?.priceSize === undefined ? undefined : `${purchase.priceSize}px`,
  } as CSSProperties;
  function selectButton(panel: ProductDetailPanel) {
    if (!previewSelection) return null;
    return <button type="button" className="retail-detail-preview-select" aria-label={`Chỉnh ${productDetailPanels[panel]}`}
      aria-pressed={previewSelection.active === panel} onClick={() => previewSelection.select(panel)} />;
  }
  function previewPart(panel: ProductDetailPanel, content: ReactNode) {
    if (!previewSelection) return content;
    return <div className="retail-detail-preview-part">
      <div inert>{content}</div>
      {selectButton(panel)}
    </div>;
  }
  const content = appearance?.content;
  const descriptionSettings = content?.description;
  const reviewSettings = content?.reviews;
  const description = previewPart("description", <div
    className="retail-detail-content-section" data-detail-content-style={Boolean(descriptionSettings?.appearance) || undefined}
    style={{ ...blockAppearanceStyle(descriptionSettings?.appearance),
      "--detail-description-font": descriptionSettings?.fontSize ? `${descriptionSettings.fontSize}px` : undefined } as CSSProperties}>
    <h2>{descriptionSettings?.title ?? "Thông tin sản phẩm"}</h2>
    <p className="retail-detail-description-copy">{product.description || "Cửa hàng chưa cập nhật mô tả sản phẩm."}</p>
  </div>);
  const reviewsSection = (matched.length > 0 || previewSelection) && previewPart("reviews", <div
    className="retail-detail-content-section" data-detail-content-style={Boolean(reviewSettings?.appearance) || undefined}
    style={blockAppearanceStyle(reviewSettings?.appearance)}>
    <h2>{reviewSettings?.title ?? "Đánh giá"} ({matched.length})</h2>
    <div className="retail-detail-reviews">{matched.slice(0, reviewSettings?.limit ?? 5).map(review => <article key={review.id}>
      <b>{review.displayName}</b>
      <span role="img" aria-label={`${review.rating} trên 5 sao`}>{reviewSettings?.rating === "score" ? `${review.rating}/5` : "★".repeat(review.rating)}</span>
      {review.body && <p>{review.body}</p>}
    </article>)}</div>
  </div>);
  return <div className="retail-detail" data-gallery-position={gallery?.position} data-detail-preview={Boolean(previewSelection) || undefined}><nav inert={Boolean(previewSelection) || undefined} className="retail-detail-breadcrumb" aria-label="Đường dẫn"><button type="button" onClick={onBack}>Trang chủ</button><span>›</span><span>{product.category}</span><span>›</span><b>{product.name}</b></nav><div className="retail-detail-layout"><div className="retail-detail-image" data-detail-selectable={Boolean(previewSelection) || undefined} style={{ aspectRatio: gallery?.ratio, "--detail-image-fit": gallery?.fit } as CSSProperties}>{product.image ? <Image src={product.image} alt={product.name} fill sizes="(max-width: 800px) 100vw, 45vw" unoptimized /> : <span aria-hidden="true">◇</span>}{selectButton("gallery")}</div><section className="retail-detail-main" data-detail-selectable={Boolean(previewSelection) || undefined} data-detail-appearance={Boolean(purchase?.appearance) || undefined} data-detail-options={purchase?.options} style={purchaseStyle}><div>{previewPart("title", <h1>{product.name}</h1>)}{average !== null && <p className="retail-detail-rating"><span>★</span> {average.toFixed(1)} · {matched.length} đánh giá</p>}{previewPart("price", <strong className="retail-detail-price">{money((variant?.price ?? product.price)+adjustment)}</strong>)}{product.description && <p className="retail-detail-intro">{product.description}</p>}{previewPart("options", <>{Boolean(product.variants?.length) && <><RetailVariantPicker variants={product.variants!} onSelect={(value) => { setVariant(value); setQuantity(1); setMessage(""); }} /></>}{product.optionGroups.map(group=><fieldset className="retail-detail-options" key={group.id}><legend>{group.name} {group.min_selections>0 && <small>· Bắt buộc</small>}</legend><div>{group.options.map(option=>{const checked=(selected[group.id]??[]).includes(option.id);return <button type="button" key={option.id} aria-pressed={checked} className={checked?"selected":""} onClick={()=>choose(group,option.id)}>{option.name}{option.price_adjustment_vnd>0 && <small> +{money(option.price_adjustment_vnd)}</small>}</button>})}</div>{group.selection_mode==="multiple" && <small>Chọn tối đa {group.max_selections}</small>}</fieldset>)}</>)}<div inert={Boolean(previewSelection) || undefined} className="retail-detail-quantity"><b>Số lượng</b><div><button type="button" aria-label="Giảm số lượng" disabled={quantity<=1} onClick={()=>setQuantity(n=>Math.max(1,n-1))}>−</button><output>{quantity}</output><button type="button" aria-label="Tăng số lượng" disabled={quantity>=limit} onClick={()=>setQuantity(n=>Math.min(limit,n+1))}>＋</button></div>{product.stock_quantity!==null && <span>{product.stock_quantity>0 ? `Còn ${product.stock_quantity}` : "Hết hàng"}</span>}</div>{message && <p className="retail-detail-message" role="status">{message}</p>}{previewPart("buttons", <div className="retail-detail-buttons" data-detail-button-style={Boolean(purchase?.buttons) || undefined} style={blockAppearanceStyle(purchase?.buttons)}><button type="button" disabled={!acceptsOrders||limit===0} onClick={event=>submit(false,event.currentTarget)}><SidebarIcon name="cart" /> Thêm vào giỏ hàng</button><button type="button" disabled={!acceptsOrders||limit===0} onClick={event=>submit(true,event.currentTarget)}>Mua ngay →</button></div>)}{!acceptsOrders && <p className="retail-detail-hint">Cửa hàng hiện chưa nhận đơn.</p>}</div>{selectButton("purchase")}</section><aside inert={Boolean(previewSelection) || undefined} className="retail-detail-services"><div><SidebarIcon name={store.delivery_enabled?"delivery":"store"} /><span><b>{store.delivery_enabled?"Giao hàng":"Nhận tại cửa hàng"}</b><small>{store.delivery_enabled ? `Trong bán kính ${(store.delivery_radius_m/1000).toLocaleString("vi-VN")} km` : "Theo thông tin cửa hàng"}</small></span></div><div><SidebarIcon name="payment" /><span><b>Thanh toán</b><small>{store.bankTransfer ? "Chuyển khoản hoặc tiền mặt" : "Tiền mặt khi nhận hàng"}</small></span></div><div><SidebarIcon name="orders" /><span><b>Theo dõi đơn hàng</b><small>Trong tài khoản mua hàng</small></span></div>{store.phone && <div><SidebarIcon name="support" /><span><b>Liên hệ cửa hàng</b><a href={`tel:${store.phone}`}>{store.phone}</a></span></div>}</aside></div><div className="retail-detail-bottom"><section className="retail-detail-content">{content?.reviewsFirst ? <>{reviewsSection}{description}</> : <>{description}{reviewsSection}</>}</section>{related.length>0 && <aside inert={Boolean(previewSelection) || undefined}><h2>Sản phẩm liên quan</h2>{related.slice(0,4).map(item=><button type="button" className="retail-related" key={item.id} onClick={()=>onRelated(item.id)}><span>{item.image && <Image src={item.image} alt="" fill sizes="72px" unoptimized />}</span><div><b>{item.name}</b><strong>{money(item.price)}</strong></div></button>)}</aside>}</div></div>;
}
