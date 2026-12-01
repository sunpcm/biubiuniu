import { createServer } from "node:http";
import { createRuntime } from "@sunpcm/niu-runtime";

// Product selects the module and owns routes. The disabled import graph has no plugin.
export async function openApplication({ enabled, events = [] }) {
  const selected = enabled ? await import("@sample/text-tools") : undefined;
  const host = await createRuntime(
    selected ? [selected.createTextPlugin({ onLifecycle: (event) => events.push(event) })] : [],
  );
  const service = selected ? host.get(selected.textTools) : undefined;
  const server = createServer((request, response) => {
    if (request.url === "/text" && service) {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ text: service.transform("  hello   plugins  ") }));
    } else {
      response.statusCode = 404;
      response.end("Not found");
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) {
    await host.close();
    throw error;
  }
  let closed;
  return {
    host,
    service,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      (closed ??= (async () => {
        await new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
        await host.close();
      })()),
  };
}
