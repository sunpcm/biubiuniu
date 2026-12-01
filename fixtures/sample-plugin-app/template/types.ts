import {
  createCapability,
  definePlugin,
  createRuntime,
  type Capability,
} from "@sunpcm/niu-runtime";
const number = createCapability<number>("test.number");
const label = createCapability<string>("test.label");
const host = await createRuntime([
  definePlugin({ provides: number, setup: () => ({ value: 42 }) }),
  definePlugin({
    provides: label,
    requires: [number],
    setup: ({ get }) => ({ value: `value:${get(number)}` }),
  }),
]);
const value: number = host.get(number);
const rendered: string = host.get(label);
void value;
void rendered;
// @ts-expect-error capability result remains a number
const wrong: string = host.get(number);
// @ts-expect-error setup must return the capability's service type
definePlugin<number>({ provides: number, setup: () => ({ value: "wrong" }) });
// @ts-expect-error default inference must keep setup aligned with the provided token
definePlugin({ provides: number, setup: () => ({ value: "wrong" }) });
void wrong;
await host.close();

const directMismatch = {
  provides: number,
  requires: [],
  setup: () => ({ value: "wrong" }),
};
// @ts-expect-error createRuntime must preserve each direct object's token/service relationship
const directHost = await createRuntime([directMismatch]);
await directHost.close();

// @ts-expect-error typed capabilities stay invariant when passed as erased values
const widenedNumber: Capability<unknown> = number;
const widenedPlugin = definePlugin<unknown>({
  provides: widenedNumber,
  setup: () => ({ value: "not-a-number" }),
});
const widenedHost = await createRuntime([widenedPlugin]);
const wronglyClaimedNumber: number = widenedHost.get(number);
void wronglyClaimedNumber;
await widenedHost.close();

// @ts-expect-error an explicit unknown plugin cannot accept a number-only token
definePlugin<unknown>({ provides: number, setup: () => ({ value: "wrong" }) });
