import { IncomingMessage } from "http";
import { isIP } from "net";

/**
 * Who a node answers. A node that is run for development signs with the
 * accounts it is given and is listened to by whatever asks, so a page that a
 * browser on this machine has open must not be among those who can ask.
 *
 * It is what go-qrl does with its virtual hosts and its origins: a request
 * names a host the node goes by, and a request that a browser makes for a
 * page comes from an origin the node was told of.
 */
export interface JsonRpcAccessConfig {
  /** The host the node listens on. */
  hostname: string;
  /**
   * Origins of pages that may ask, as a browser sends them
   * (`https://app.example`), besides those of this machine. `*` is any.
   */
  allowedOrigins?: string[];
  /** Names the node goes by, besides `localhost`. `*` is any. */
  allowedHosts?: string[];
}

/** The most a request over HTTP is, as in go-qrl: 5 MiB. */
export const HTTP_BODY_LIMIT = 5 * 1024 * 1024;

/** The most a message over a WebSocket is, as in go-qrl: 32 MiB. */
export const WS_MESSAGE_LIMIT = 32 * 1024 * 1024;

const LOOPBACK_NAMES = ["localhost"];

export type AccessRefusal =
  | { status: 403; words: "invalid host specified" }
  | { status: 403; words: "origin not allowed" };

/** Why a request is not answered, or `undefined` when it is. */
export function refuseAccess(
  req: IncomingMessage,
  config: JsonRpcAccessConfig
): AccessRefusal | undefined {
  if (!isHostAllowed(req.headers.host, config)) {
    return { status: 403, words: "invalid host specified" };
  }

  if (!isOriginAllowed(headerValue(req.headers.origin), config)) {
    return { status: 403, words: "origin not allowed" };
  }

  return undefined;
}

/**
 * A name that another machine gave to the address of this one is how a page
 * gets past the origin a browser holds it to (DNS rebinding). An address is
 * no such name, and neither is a name the node was told it goes by.
 */
export function isHostAllowed(
  hostHeader: string | undefined,
  config: JsonRpcAccessConfig
): boolean {
  const allowedHosts = config.allowedHosts ?? [];
  if (allowedHosts.includes("*")) {
    return true;
  }

  // A request of HTTP/1.0 may name no host: there is no name to go wrong.
  if (hostHeader === undefined || hostHeader === "") {
    return true;
  }

  const host = hostOf(hostHeader);
  if (host === undefined) {
    return false;
  }

  if (isIP(host) !== 0) {
    return true;
  }

  return [...LOOPBACK_NAMES, config.hostname, ...allowedHosts]
    .map((name) => name.toLowerCase())
    .includes(host);
}

/**
 * What is not a browser sends no origin, and is answered. A page of this
 * machine is answered, as it is the application that is developed. Any other
 * page is one the node was told of, or is not answered.
 */
export function isOriginAllowed(
  origin: string | undefined,
  config: JsonRpcAccessConfig
): boolean {
  if (origin === undefined) {
    return true;
  }

  const allowedOrigins = config.allowedOrigins ?? [];
  if (allowedOrigins.includes("*")) {
    return true;
  }

  if (
    allowedOrigins.some(
      (allowed) => allowed.toLowerCase() === origin.toLowerCase()
    )
  ) {
    return true;
  }

  return isLoopbackOrigin(origin);
}

function isLoopbackOrigin(origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    // "null", which a page from a file or a sandbox sends, is no origin.
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }

  const host = stripBrackets(url.hostname.toLowerCase());
  if (LOOPBACK_NAMES.includes(host) || host.endsWith(".localhost")) {
    return true;
  }

  return isLoopbackAddress(host);
}

function isLoopbackAddress(host: string): boolean {
  if (isIP(host) === 4) {
    return host.startsWith("127.");
  }

  return isIP(host) === 6 && (host === "::1" || host === "0:0:0:0:0:0:0:1");
}

/** The host of a Host header, without its port and in lower case. */
function hostOf(hostHeader: string): string | undefined {
  const value = hostHeader.trim().toLowerCase();

  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) {
      return undefined;
    }
    const rest = value.slice(end + 1);
    if (rest !== "" && !/^:[0-9]*$/.test(rest)) {
      return undefined;
    }
    return value.slice(1, end);
  }

  const match = /^([^:/?#@\s]+)(:[0-9]*)?$/.exec(value);
  return match === null ? undefined : match[1];
}

function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
