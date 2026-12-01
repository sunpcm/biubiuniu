declare const capabilityType: unique symbol;

/** Metadata shared by typed capabilities and heterogeneous dependency lists. */
export interface CapabilityToken {
  readonly id: string;
  readonly key: symbol;
}

/** A token is shared explicitly by the provider and its direct consumers. */
export interface Capability<T> extends CapabilityToken {
  readonly [capabilityType]: (value: T) => T;
}

export interface PluginContext {
  get<T>(capability: Capability<T>): T;
}

export interface PluginInstance<T> {
  readonly value: T;
  start?(): void | Promise<void>;
  /** Stop accepting work. Must be safe even if start was never reached. */
  stop?(): void | Promise<void>;
  /** Release owned resources; a failed setup must release its own partial resources. */
  close?(): void | Promise<void>;
}

abstract class RuntimePlugin {
  readonly #pluginBrand = true;
  abstract readonly provides: CapabilityToken;
  abstract readonly requires: readonly CapabilityToken[];
  /** Pure synchronous configuration validation; no resources should be allocated here. */
  abstract readonly validate?: () => void;
  abstract readonly setup: (
    context: PluginContext,
  ) => PluginInstance<unknown> | Promise<PluginInstance<unknown>>;

  static is(plugin: unknown): plugin is RuntimePlugin {
    return typeof plugin === "object" && plugin !== null && #pluginBrand in plugin;
  }
}

export type RuntimeLifecyclePhase = "validate" | "setup" | "start" | "stop" | "close";

/** A deliberately closed event shape; plugin errors and configuration never cross this port. */
export interface RuntimeObservation {
  readonly phase: RuntimeLifecyclePhase;
  readonly plugin: string;
  readonly status: "success" | "error";
  readonly durationMs: number;
  readonly code?: string;
}

export interface RuntimeObserver {
  /** Observer failures are isolated from the host. */
  record(event: RuntimeObservation): void | PromiseLike<void>;
}

export interface RuntimeOptions {
  observer?: RuntimeObserver;
}

export interface Runtime {
  get<T>(capability: Capability<T>): T;
  close(): Promise<void>;
}

export class RuntimeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RuntimeError";
  }
}

export class RuntimeLifecycleError extends AggregateError {
  constructor(
    readonly code: string,
    errors: readonly unknown[],
    message: string,
    cause?: unknown,
  ) {
    super(errors, message, cause === undefined ? undefined : { cause });
    this.name = "RuntimeLifecycleError";
  }
}

export function createCapability<T>(id: string): Capability<T> {
  if (!/^[a-zA-Z][a-zA-Z0-9._-]*$/.test(id))
    throw new RuntimeError(
      "runtime_invalid_id",
      "Capability id must be a non-empty stable identifier",
    );
  return Object.freeze({ id, key: Symbol(id) }) as Capability<T>;
}

export type PluginDefinition<T> = {
  readonly provides: Capability<T>;
  readonly requires?: readonly CapabilityToken[];
  readonly validate?: () => void;
  readonly setup: (context: PluginContext) => PluginInstance<T> | Promise<PluginInstance<T>>;
};

class DefinedPlugin<T> extends RuntimePlugin {
  readonly provides: Capability<T>;
  readonly requires: readonly CapabilityToken[];
  readonly validate?: () => void;
  readonly setup: (context: PluginContext) => PluginInstance<T> | Promise<PluginInstance<T>>;

  constructor(definition: PluginDefinition<T>) {
    super();
    this.provides = definition.provides;
    this.requires = Object.freeze([...(definition.requires ?? [])]);
    this.validate = definition.validate;
    this.setup = definition.setup;
    Object.freeze(this);
  }
}

export type Plugin<T> = DefinedPlugin<T>;

export function definePlugin<T>(plugin: PluginDefinition<T>): Plugin<T> {
  return new DefinedPlugin(plugin);
}

const observationFailureCodes: Record<RuntimeLifecyclePhase, string> = {
  validate: "validate_failed",
  setup: "setup_failed",
  start: "start_failed",
  stop: "stop_failed",
  close: "close_failed",
};

function observerFor(options: RuntimeOptions): RuntimeObserver | undefined {
  const observer = options.observer;
  if (observer === undefined) return undefined;
  if (typeof observer !== "object" || observer === null)
    throw new RuntimeError("runtime_invalid_observer", "Runtime observer must be an object");
  let record: unknown;
  try {
    record = observer.record;
  } catch {
    throw new RuntimeError("runtime_invalid_observer", "Runtime observer record must be callable");
  }
  if (typeof record !== "function")
    throw new RuntimeError("runtime_invalid_observer", "Runtime observer record must be callable");
  return observer;
}

function recordObservation(
  observer: RuntimeObserver | undefined,
  plugin: RuntimePlugin,
  phase: RuntimeLifecyclePhase,
  startedAt: number,
  failed: boolean,
): void {
  if (!observer) return;
  const event: RuntimeObservation = Object.freeze({
    phase,
    plugin: plugin.provides.id,
    status: failed ? "error" : "success",
    durationMs: Math.max(0, Date.now() - startedAt),
    ...(failed ? { code: observationFailureCodes[phase] } : {}),
  });
  let result: void | PromiseLike<void>;
  try {
    result = observer.record(event);
  } catch {
    return;
  }
  // Attach the rejection handler synchronously without delaying the lifecycle.
  void Promise.resolve(result).catch(() => {});
}

function observeSync(
  observer: RuntimeObserver | undefined,
  plugin: RuntimePlugin,
  phase: "validate",
  work: () => void,
): void {
  const startedAt = Date.now();
  try {
    work();
    recordObservation(observer, plugin, phase, startedAt, false);
  } catch (error) {
    recordObservation(observer, plugin, phase, startedAt, true);
    throw error;
  }
}

async function observeAsync(
  observer: RuntimeObserver | undefined,
  plugin: RuntimePlugin,
  phase: Exclude<RuntimeLifecyclePhase, "validate">,
  work: () => void | Promise<void>,
): Promise<void> {
  const startedAt = Date.now();
  try {
    await work();
    recordObservation(observer, plugin, phase, startedAt, false);
  } catch (error) {
    recordObservation(observer, plugin, phase, startedAt, true);
    throw error;
  }
}

/** Structural/configuration validation completes before the first plugin setup. */
function orderedPlugins(
  input: readonly RuntimePlugin[],
  observer: RuntimeObserver | undefined,
): RuntimePlugin[] {
  const plugins = input;
  const providers = new Map<string, RuntimePlugin>();
  for (const plugin of plugins) {
    if (providers.has(plugin.provides.id))
      throw new RuntimeError("runtime_duplicate_id", `Duplicate capability: ${plugin.provides.id}`);
    providers.set(plugin.provides.id, plugin);
  }
  const result: RuntimePlugin[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  function visit(plugin: RuntimePlugin): void {
    const id = plugin.provides.id;
    if (visited.has(id)) return;
    if (visiting.has(id))
      throw new RuntimeError("runtime_dependency_cycle", `Dependency cycle at ${id}`);
    visiting.add(id);
    for (const token of plugin.requires) {
      const provider = providers.get(token.id);
      if (!provider)
        throw new RuntimeError("runtime_missing_dependency", `Missing dependency: ${token.id}`);
      if (provider.provides.key !== token.key)
        throw new RuntimeError("runtime_token_mismatch", `Different tokens use id ${token.id}`);
      visit(provider);
    }
    visiting.delete(id);
    visited.add(id);
    result.push(plugin);
  }
  for (const plugin of plugins) visit(plugin);
  for (const plugin of result) observeSync(observer, plugin, "validate", () => plugin.validate?.());
  return result;
}

export async function createRuntime(
  plugins: readonly RuntimePlugin[],
  options: RuntimeOptions = {},
): Promise<Runtime> {
  if (!plugins.every(RuntimePlugin.is))
    throw new RuntimeError("runtime_invalid_plugin", "Plugins must be created with definePlugin");
  const observer = observerFor(options);
  const ordered = orderedPlugins(plugins, observer);
  const values = new Map<symbol, unknown>();
  const instances: { plugin: RuntimePlugin; instance: PluginInstance<unknown> }[] = [];
  let closing = false;
  let closed: Promise<void> | undefined;

  function get<T>(capability: Capability<T>): T {
    if (!values.has(capability.key))
      throw new RuntimeError(
        "runtime_missing_capability",
        `Capability not available: ${capability.id}`,
      );
    return values.get(capability.key) as T;
  }

  async function release(): Promise<unknown[]> {
    const errors: unknown[] = [];
    for (const method of ["stop", "close"] as const) {
      for (const { plugin, instance } of [...instances].reverse()) {
        try {
          await observeAsync(observer, plugin, method, () => instance[method]?.());
        } catch (error) {
          errors.push(error);
        }
      }
    }
    values.clear();
    return errors;
  }

  try {
    for (const plugin of ordered) {
      const required = new Set(plugin.requires.map((token) => token.key));
      let instance!: PluginInstance<unknown>;
      await observeAsync(observer, plugin, "setup", async () => {
        instance = await plugin.setup({
          get: <T>(capability: Capability<T>): T => {
            if (!required.has(capability.key))
              throw new RuntimeError(
                "runtime_undeclared_dependency",
                `Undeclared dependency: ${capability.id}`,
              );
            return get(capability);
          },
        });
      });
      instances.push({ plugin, instance });
      values.set(plugin.provides.key, instance.value);
    }
    for (const { plugin, instance } of instances)
      await observeAsync(observer, plugin, "start", () => instance.start?.());
  } catch (error) {
    closing = true;
    const cleanupErrors = await release();
    if (cleanupErrors.length)
      throw new RuntimeLifecycleError(
        "runtime_initialization_failed",
        [error, ...cleanupErrors],
        "Plugin initialization and cleanup failed",
        error,
      );
    throw error;
  }

  return Object.freeze({
    get: <T>(capability: Capability<T>): T => {
      if (closing) throw new RuntimeError("runtime_closed", "Runtime is closing or closed");
      return get(capability);
    },
    close: (): Promise<void> => {
      if (!closed) {
        closing = true;
        // Defer cleanup until the shared promise is assigned (including reentrant calls).
        closed = Promise.resolve().then(async () => {
          const errors = await release();
          if (errors.length)
            throw new RuntimeLifecycleError(
              "runtime_cleanup_failed",
              errors,
              "Plugin cleanup failed",
            );
        });
      }
      return closed;
    },
  });
}
