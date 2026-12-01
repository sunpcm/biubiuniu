import { toNextJsHandler } from "@sunpcm/niu-next";
import { getApplication } from "../../../../platform";
import { observeHttpRequest } from "../../../../observability";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return observeHttpRequest("request.auth", "auth_request_failed", async () =>
    toNextJsHandler((await getApplication()).auth).GET(request),
  );
}
export async function POST(request: Request) {
  return observeHttpRequest("request.auth", "auth_request_failed", async () =>
    toNextJsHandler((await getApplication()).auth).POST(request),
  );
}
