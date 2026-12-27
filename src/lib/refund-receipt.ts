/** Photos of refund transfers (migration 202612270002): private bucket, "<store id>/<uuid>.<ext>". */
export const refundReceiptBucket = "store-refund-receipts";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Whether `path` is a receipt file name of this store, as the upload makes it (the database checks again). */
export function isRefundReceiptPath(storeId: string, path: string) {
  return new RegExp(`^${uuid}$`).test(storeId) && new RegExp(`^${storeId}/${uuid}\\.(webp|jpg|png)$`).test(path);
}

type StorageClient = { storage: { from: (bucket: string) => { createSignedUrls: (paths: string[], expiresIn: number) => Promise<{ data: { path: string | null; signedUrl: string | null }[] | null }> } } };

/** Short links (10 minutes) to receipt photos, by file name. Files the client may not read are left out. */
export async function refundReceiptUrls(client: StorageClient, paths: readonly (string | null | undefined)[]) {
  const wanted = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  if (!wanted.length) return urls;
  const { data } = await client.storage.from(refundReceiptBucket).createSignedUrls(wanted, 600);
  for (const item of data ?? []) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  return urls;
}
