export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    ["phase-production-build", "phase-export"].includes(process.env.NEXT_PHASE ?? "")
  )
    return;
  const { getApplication } = await import("./platform");
  await getApplication();
}
