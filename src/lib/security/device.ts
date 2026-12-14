/** A short, readable device name from a User-Agent string, e.g. "Chrome · Windows". */
export function deviceLabel(userAgent: string | null | undefined) {
  const ua = userAgent ?? "";
  // "node" alone: a sign-in finished on the GrowDesk server before the visitor's agent was forwarded.
  if (!ua || ua === "node") return "Không rõ thiết bị";
  const browser =
    /Zalo/i.test(ua) ? "Zalo"
      : /coc_coc|CocCoc/i.test(ua) ? "Cốc Cốc"
        : /Edg(A|iOS)?\//.test(ua) ? "Edge"
          : /OPR\/|Opera/.test(ua) ? "Opera"
            : /SamsungBrowser/.test(ua) ? "Samsung Internet"
              : /Firefox|FxiOS/.test(ua) ? "Firefox"
                : /Chrome|CriOS/.test(ua) ? "Chrome"
                  : /Safari/.test(ua) ? "Safari"
                    : /node|undici|curl|python|axios|Go-http/i.test(ua) ? "Công cụ tự động"
                      : "Trình duyệt khác";
  const os =
    /iPhone/.test(ua) ? "iPhone"
      : /iPad/.test(ua) ? "iPad"
        : /Android/.test(ua) ? "Android"
          : /Windows/.test(ua) ? "Windows"
            : /Mac OS X|Macintosh/.test(ua) ? "macOS"
              : /Linux/.test(ua) ? "Linux"
                : "";
  return os ? `${browser} · ${os}` : browser;
}
