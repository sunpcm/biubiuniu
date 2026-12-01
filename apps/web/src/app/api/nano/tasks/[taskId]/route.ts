import { NextResponse } from "next/server";
import { getNanoRuntime } from "@/composition/nano";
import { toPublicTask } from "@/lib/nano/dto";
import { NANO_PRIVATE_READ_HEADERS, nanoAuthRequiredResponse, nanoErrorResponse, nanoTaskNotFoundResponse } from "@/lib/nano/errors";
import { nanoReadScope, resolveNanoPrincipal } from "@/lib/nano/identity";

type Params = Promise<{ taskId: string }>;

export async function GET(_request: Request, { params }: { params: Params }) {
  const { taskId } = await params;
  const runtime = await getNanoRuntime();
  const principal = await resolveNanoPrincipal();
  if (!principal) return nanoAuthRequiredResponse();

  try {
    const task = await runtime.coordinator.getReadable(taskId, nanoReadScope(principal));
    if (!task) return nanoTaskNotFoundResponse();
    return NextResponse.json(
      { success: true, data: toPublicTask(task) },
      { headers: NANO_PRIVATE_READ_HEADERS },
    );
  } catch (error) {
    return nanoErrorResponse(error);
  }
}
