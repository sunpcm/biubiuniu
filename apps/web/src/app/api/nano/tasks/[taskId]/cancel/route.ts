import { NextResponse } from "next/server";
import { getNanoRuntime } from "@/composition/nano";
import { NANO_PRIVATE_READ_HEADERS, nanoAuthRequiredResponse, nanoErrorResponse, nanoTaskNotFoundResponse } from "@/lib/nano/errors";
import { nanoReadScope, resolveNanoPrincipal } from "@/lib/nano/identity";
import { NanoInvalidStateError, nanoSubjectKey } from "@sunpcm/niu-feature-nano";

type Params = Promise<{ taskId: string }>;

export async function POST(_request: Request, { params }: { params: Params }) {
  const { taskId } = await params;
  const runtime = await getNanoRuntime();
  const principal = await resolveNanoPrincipal();
  if (!principal) return nanoAuthRequiredResponse();

  try {
    const task = await runtime.coordinator.get(taskId);
    if (
      !task ||
      task.productId !== runtime.productId ||
      task.subjectKey !== nanoSubjectKey(principal.subject)
    ) {
      return nanoTaskNotFoundResponse();
    }

    const updated = await runtime.coordinator.cancel(taskId).catch(async (error: unknown) => {
      // A state-specific write error is also a task metadata projection.
      if (error instanceof NanoInvalidStateError &&
          !(await runtime.coordinator.canRead(taskId, nanoReadScope(principal)))) {
        return null;
      }
      throw error;
    });
    if (!updated) return nanoTaskNotFoundResponse();
    // The write rule intentionally remains unchanged pending product policy.
    // A successful write is not authorization to return the task's metadata.
    // The write already completed. A failed projection must not be reported
    // as a failed mutation or disclose the unverified result.
    if (!(await runtime.coordinator.canRead(updated.id, nanoReadScope(principal)).catch(() => false))) {
      return new NextResponse(null, { status: 204, headers: NANO_PRIVATE_READ_HEADERS });
    }
    return NextResponse.json({
      success: true,
      data: {
        taskId: updated.id,
        status: updated.status,
        refunded: updated.status === "canceled",
      },
    }, { headers: NANO_PRIVATE_READ_HEADERS });
  } catch (error) {
    return nanoErrorResponse(error);
  }
}
