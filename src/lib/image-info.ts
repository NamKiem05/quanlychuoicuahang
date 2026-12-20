// Reads the format and pixel size of an uploaded image from its bytes (PNG, JPEG, WebP), so the
// server checks what the file really is instead of trusting its name or the browser's MIME type.

export type ImageInfo = { type: "image/png" | "image/jpeg" | "image/webp"; ext: "png" | "jpg" | "webp"; width: number; height: number };

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) && ascii(bytes, 12, 4) === "IHDR") {
    return { type: "image/png", ext: "png", width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker === 0xff) { i += 1; continue; }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      const length = u16be(bytes, i + 2);
      if (length < 2) return null;
      // Start of frame (baseline, progressive, …), not DHT (c4), JPG (c8) or DAC (cc).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: "image/jpeg", ext: "jpg", width: u16be(bytes, i + 7), height: u16be(bytes, i + 5) };
      }
      i += 2 + length;
    }
    return null;
  }
  if (bytes.length >= 30 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    const chunk = ascii(bytes, 12, 4);
    if (chunk === "VP8X") return { type: "image/webp", ext: "webp", width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
    if (chunk === "VP8L" && bytes[20] === 0x2f) {
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
      return { type: "image/webp", ext: "webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { type: "image/webp", ext: "webp", width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
    }
  }
  return null;
}

/** Largest image an admin can upload to platform-assets (the bucket's file_size_limit). */
export const platformImageMaxBytes = 3 * 1024 * 1024;
export const categoryImageMaxBytes = platformImageMaxBytes;

export function categoryImageProblem(info: ImageInfo | null, size: number) {
  if (size > categoryImageMaxBytes) return "Ảnh tối đa 3 MB.";
  if (!info || !info.width || !info.height) return "Ảnh phải là PNG, JPG hoặc WebP hợp lệ.";
  if (Math.max(info.width, info.height) > 4096) return "Mỗi chiều ảnh danh mục tối đa 4096 px.";
  return null;
}

/** Why an image cannot be a home page banner (or a promotion image), in Vietnamese; null when fine. */
export function bannerImageProblem(info: ImageInfo | null, size: number) {
  if (size > platformImageMaxBytes) return "Ảnh tối đa 3 MB.";
  if (!info) return "Ảnh phải là PNG, JPG hoặc WebP hợp lệ.";
  if (info.width < 800 || info.height < 300) return `Ảnh cần rộng ít nhất 800 px và cao ít nhất 300 px (ảnh này ${info.width}×${info.height}).`;
  const ratio = info.width / info.height;
  if (ratio < 1.5 || ratio > 4) return `Banner cần ảnh ngang, tỉ lệ từ 3:2 đến 4:1 (ảnh này ${info.width}×${info.height}).`;
  return null;
}
