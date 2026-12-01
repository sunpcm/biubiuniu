import type { Capability, Plugin } from "@sunpcm/niu-runtime";
export interface TextTools {
  transform(input: string): string;
  stats(): { entries: number; accepting: boolean; closed: boolean };
}
export const textTools: Capability<TextTools>;
export function createTextPlugin(options?: {
  onLifecycle?: (event: "setup" | "start" | "stop" | "close") => void;
}): Plugin<TextTools>;
