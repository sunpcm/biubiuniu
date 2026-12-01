const net = require("node:net");
const connect = net.Socket.prototype.connect;
const loopbackHost = "127.0.0.1";

function refuse() {
  throw new Error("SAMPLE_AUTH_NETWORK_REFUSED");
}

function isPortArgument(value) {
  return typeof value === "number" || (typeof value === "string" && Number(value) >= 0);
}

function optionWithHost(options) {
  const descriptors = Object.getOwnPropertyDescriptors(options);
  delete descriptors.host;
  const copy = Object.create(Object.getPrototypeOf(options));
  Object.defineProperties(copy, descriptors);
  Object.defineProperty(copy, "host", {
    configurable: true,
    enumerable: true,
    value: loopbackHost,
    writable: true,
  });
  return copy;
}

function guardedConnectArgs(args) {
  let options;
  let normalizedArgs;
  if (Array.isArray(args[0])) {
    // Node's internal net.connect path passes [normalizedOptions, callback].
    normalizedArgs = args[0];
    options = args[0][0];
  } else if (args[0] && typeof args[0] === "object") {
    options = args[0];
  } else if (isPortArgument(args[0])) {
    options = { port: args[0], host: args[1] };
  } else if (typeof args[0] === "string") {
    options = { path: args[0] };
  }

  if (!options || options.path !== undefined) {
    refuse();
  }

  if (
    options.host !== undefined &&
    options.hostname !== undefined &&
    options.host !== options.hostname
  ) {
    refuse();
  }
  const host = options.host ?? options.hostname;
  const port = Number(options.port);
  if (host !== loopbackHost || !Number.isInteger(port) || port < 1 || port > 65535) {
    refuse();
  }

  if (options.host === loopbackHost) return args;

  const normalizedOptions = optionWithHost(options);
  if (!normalizedArgs) return [normalizedOptions, ...args.slice(1)];

  // Preserve Node's normalizedArgsSymbol and any other enumerable symbols.
  const nextNormalizedArgs = Object.assign([], normalizedArgs);
  nextNormalizedArgs[0] = normalizedOptions;
  return [nextNormalizedArgs];
}

net.Socket.prototype.connect = function (...args) {
  return connect.apply(this, guardedConnectArgs(args));
};
