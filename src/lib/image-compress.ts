/*
 * Shrinks a photo in the browser before it is uploaded to Storage (dish photos, logos, banners).
 * Phone photos are often 1–5 MB; resized to what the storefront shows and re-encoded they are
 * usually 100–300 KB, which saves storage and makes the storefront load fast on mobile data.
 *
 * - The photo is turned upright (EXIF orientation) and its longest side is limited to `maxSide`.
 * - Output is WebP; where the browser cannot encode WebP, JPEG for opaque images and PNG for images
 *   with transparency (a logo on a transparent background stays transparent).
 * - The original is kept when it is already small enough and re-encoding would not make it smaller,
 *   or when the browser cannot decode or encode it.
 *
 * The decisions are plain functions (fitWithin, pickUpload) so they can be unit tested without a canvas.
 */

export const uploadTypes: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Largest file accepted before compression (phone photos); the bucket limit (5 MB) applies to the result. */
export const maxInputBytes = 20 * 1024 * 1024;
export const maxUploadBytes = 5 * 1024 * 1024;

/** Size that fits within maxSide × maxSide, keeping the ratio and never enlarging. */
export function fitWithin(width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), resized: scale < 1 };
}

export type UploadChoice = { blob: Blob; type: string; extension: string; compressed: boolean };

/**
 * Which file to upload: the re-encoded one when it is smaller (or the photo had to be resized),
 * otherwise the original. Returns null when neither can be uploaded (unknown type or too large).
 */
export function pickUpload(original: Blob, encoded: Blob | null, resized: boolean): UploadChoice | null {
  const encodedOk = encoded && uploadTypes[encoded.type] && encoded.size <= maxUploadBytes;
  const originalOk = uploadTypes[original.type] && original.size <= maxUploadBytes;
  if (encodedOk && (resized || !originalOk || encoded.size < original.size)) {
    return { blob: encoded, type: encoded.type, extension: uploadTypes[encoded.type], compressed: true };
  }
  if (originalOk) return { blob: original, type: original.type, extension: uploadTypes[original.type], compressed: false };
  return null;
}

/** "3,0 MB", "180 KB": for messages. */
export function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

function hasTransparency(context: CanvasRenderingContext2D, width: number, height: number) {
  const pixels = context.getImageData(0, 0, width, height).data;
  for (let index = 3; index < pixels.length; index += 4) if (pixels[index] < 255) return true;
  return false;
}

async function decode(file: Blob) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Older browsers without the options argument still apply EXIF orientation when drawing.
    return createImageBitmap(file);
  }
}

/** The file to upload for `file`, shrunk to `maxSide`. Null when it cannot be uploaded. */
export async function prepareImageUpload(file: File, { maxSide, quality = 0.82 }: { maxSide: number; quality?: number }): Promise<UploadChoice | null> {
  if (!uploadTypes[file.type]) return null;
  let encoded: Blob | null = null;
  let resized = false;
  try {
    const bitmap = await decode(file);
    const size = fitWithin(bitmap.width, bitmap.height, maxSide);
    resized = size.resized;
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (context) {
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      bitmap.close();
      const transparent = file.type !== "image/jpeg" && hasTransparency(context, size.width, size.height);
      encoded = await encode(canvas, "image/webp", quality);
      // Browsers that cannot encode WebP return PNG instead.
      if (encoded?.type !== "image/webp") encoded = await encode(canvas, transparent ? "image/png" : "image/jpeg", quality);
    }
  } catch {
    encoded = null;
    resized = false;
  }
  return pickUpload(file, encoded, resized);
}
