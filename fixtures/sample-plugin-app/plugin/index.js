import { createCapability, definePlugin } from "@sunpcm/niu-runtime";

export const textTools = createCapability("sample.text-tools");
/** Deterministic text transform with a bounded, owned in-memory history. */
export function createTextPlugin({ onLifecycle = () => {} } = {}) {
  return definePlugin({
    provides: textTools,
    setup: () => {
      const history = [];
      let accepting = false;
      let closed = false;
      onLifecycle("setup");
      return {
        value: {
          transform(input) {
            if (!accepting) throw new Error("text_tools_stopped");
            if (typeof input !== "string" || input.length > 1000)
              throw new Error("text_tools_invalid_input");
            const output = input.trim().replace(/\s+/g, " ").toUpperCase();
            history.push(output);
            if (history.length > 10) history.shift();
            return output;
          },
          stats: () => ({ entries: history.length, accepting, closed }),
        },
        start: () => {
          accepting = true;
          onLifecycle("start");
        },
        stop: () => {
          accepting = false;
          onLifecycle("stop");
        },
        close: () => {
          history.length = 0;
          closed = true;
          onLifecycle("close");
        },
      };
    },
  });
}
