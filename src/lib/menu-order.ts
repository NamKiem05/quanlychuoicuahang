// Menu order (migration 202612060012, /dashboard/menu/order): storefronts list dishes by products.sort_order.

/**
 * Runs a products query in the merchant's menu order. Before migration 202612060012 the column is missing
 * (42703): the query is run again in the previous order (newest first), so the menu still shows.
 */
export async function inMenuOrder<R extends { error: { code?: string } | null }>(run: (sortOrderColumn: boolean) => PromiseLike<R>): Promise<R> {
  const result = await run(true);
  return result.error?.code === "42703" ? run(false) : result;
}
