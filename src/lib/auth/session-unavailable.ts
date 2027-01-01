/**
 * Answer of the proxy when the session check itself failed: access stays blocked (503). A browser
 * opening a page gets a readable page with a retry link; any other request keeps the short text.
 * The page is static (no request data in it) and works without JavaScript: the empty href asks for
 * the same address again.
 */
const text = "Chưa thể xác minh phiên làm việc. Vui lòng thử lại.";

const page = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Chưa tải được trang | GrowDesk</title><style>body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#f6f8fa;color:#4a5568;font:16px/1.55 system-ui,sans-serif}main{max-width:480px}h1{margin:0 0 8px;color:#132c4c;font-size:24px;line-height:1.3}p{margin:0 0 20px}a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:8px;background:#1b66d3;color:#fff;font-weight:600;text-decoration:none}a:focus-visible{outline:2px solid #1b66d3;outline-offset:2px}</style></head><body><main role="alert"><h1>Chưa tải được trang này</h1><p>Hệ thống đang bận nên chưa kiểm tra được phiên đăng nhập của bạn. Bạn chờ vài giây rồi thử lại nhé.</p><a href="">Thử lại</a></main></body></html>`;

export function sessionUnavailableResponse(request: { method: string; headers: Headers }) {
  const wantsPage = request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
  return {
    body: wantsPage ? page : text,
    init: {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "5", "Content-Type": `${wantsPage ? "text/html" : "text/plain"}; charset=utf-8` },
    },
  };
}
