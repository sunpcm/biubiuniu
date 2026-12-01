import { getApplication } from "../../../platform";
import { observeHttpRequest } from "../../../observability";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return observeHttpRequest("request.workspace", "workspace_request_failed", async () => {
    const { guards } = await getApplication();
    const session = await guards.getFreshSession();
    if (!session) return Response.json({ code: "UNAUTHENTICATED" }, { status: 401 });
    const workspace = await guards.getWorkspaceContext();
    const requested = new URL(request.url).searchParams.get("organizationId");
    if (requested && requested !== workspace?.organizationId)
      return Response.json({ code: "NOT_A_LIVE_MEMBER" }, { status: 403 });
    return Response.json(workspace);
  });
}
