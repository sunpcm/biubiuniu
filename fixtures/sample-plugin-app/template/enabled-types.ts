import { createRuntime } from "@sunpcm/niu-runtime";
import { createTextPlugin, textTools } from "@sample/text-tools";
const host = await createRuntime([createTextPlugin()]);
const text: string = host.get(textTools).transform("typed");
void text;
// @ts-expect-error the plugin accepts text only
host.get(textTools).transform(123);
await host.close();
