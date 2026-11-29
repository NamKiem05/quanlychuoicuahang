import { themePageRequest } from "@/lib/theme-page-api";

type Context = { params: Promise<{ themeId: string }> };

export async function GET(request: Request, { params }: Context) {
  return themePageRequest(request, "list", (await params).themeId);
}

export async function POST(request: Request, { params }: Context) {
  return themePageRequest(request, "create", (await params).themeId);
}
