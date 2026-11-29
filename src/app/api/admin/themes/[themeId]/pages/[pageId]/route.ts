import { themePageRequest } from "@/lib/theme-page-api";

type Context = { params: Promise<{ themeId: string; pageId: string }> };

export async function GET(request: Request, { params }: Context) {
  const { themeId, pageId } = await params;
  return themePageRequest(request, "get", themeId, pageId);
}

export async function PATCH(request: Request, { params }: Context) {
  const { themeId, pageId } = await params;
  return themePageRequest(request, "edit", themeId, pageId);
}

export async function DELETE(request: Request, { params }: Context) {
  const { themeId, pageId } = await params;
  return themePageRequest(request, "delete", themeId, pageId);
}
