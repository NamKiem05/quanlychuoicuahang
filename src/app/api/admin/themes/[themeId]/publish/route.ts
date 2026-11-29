import { themePageRequest } from "@/lib/theme-page-api";

export async function POST(request: Request, { params }: { params: Promise<{ themeId: string }> }) {
  return themePageRequest(request, "publish", (await params).themeId);
}
