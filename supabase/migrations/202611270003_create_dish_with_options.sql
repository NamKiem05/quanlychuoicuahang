create function public.create_dish_with_options(target_store uuid, dish jsonb, groups jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  dish_id uuid;
  group_data jsonb;
  category uuid := (dish->>'category_id')::uuid;
begin
  if not public.has_store_role(target_store) or public.get_store_merchandise_mode(target_store) <> 'food' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if category is not null and not exists (select 1 from public.categories where id=category and store_id=target_store) then
    raise exception 'invalid category';
  end if;
  if groups is null or jsonb_typeof(groups) <> 'array' or jsonb_array_length(groups) not between 1 and 40 then
    raise exception 'invalid option groups';
  end if;
  insert into public.products(store_id,category_id,name,slug,description,price_vnd,stock_quantity,image_url,status)
  values(target_store,category,dish->>'name',dish->>'slug',dish->>'description',(dish->>'price_vnd')::bigint,
    (dish->>'stock_quantity')::integer,dish->>'image_url',(dish->>'status')::public.product_status)
  returning id into dish_id;
  for group_data in select value from jsonb_array_elements(groups) loop
    perform public.store_save_product_option_group(dish_id,null,group_data->>'name',group_data->>'mode',
      (group_data->>'required')::boolean,group_data->'options');
  end loop;
  return dish_id;
end $$;
revoke all on function public.create_dish_with_options(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.create_dish_with_options(uuid,jsonb,jsonb) to authenticated;
