import dns from "node:dns/promises";
import net from "node:net";
import type { ConnectorSafeErrorCode } from "@phantom/domain";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BYTES = 1_048_576; // 1 MB
const DEFAULT_MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class SafeFetchError extends Error {
  public readonly code: ConnectorSafeErrorCode;
  public readonly retryAfterSeconds?: number;

  constructor(
    code: ConnectorSafeErrorCode,
    safeMessage: string,
    retryAfterSeconds?: number
  ) {
    super(safeMessage);
    this.name = "SafeFetchError";
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface SafeFetchOptions {
  allowedHosts: readonly string[];
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  expectedContentTypes?: readonly string[];
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResult<T = unknown> {
  status: number;
  data: T;
  finalUrl: string;
  contentType: string;
}

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = parseIpv4(ip);
  if (!octets) return true;
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 0 && octets[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && octets[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split("%")[0] ?? "";
  if (normalized === "::" || normalized === "::1") {
    return true;
  }
  // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (normalized.startsWith("::ffff:")) {
    const rest = normalized.slice("::ffff:".length);
    if (net.isIPv4(rest)) {
      return isPrivateOrReservedIpv4(rest);
    }
  }
  const firstHextet = normalized.split(":")[0] ?? "";
  const val = Number.parseInt(firstHextet || "0", 16);
  if (Number.isNaN(val)) return true;
  // fc00::/7 (ULA: fc00..fdff)
  if ((val & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((val & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (multicast)
  if ((val & 0xff00) === 0xff00) return true;
  return false;
}

export function isDisallowedIpAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (kind === 6) {
    return isPrivateOrReservedIpv6(ip);
  }
  return true;
}

async function validateHopUrl(
  rawUrl: string,
  allowedHosts: ReadonlySet<string>,
  dnsLookup: (hostname: string) => Promise<Array<{ address: string; family: number }>>
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SafeFetchError("POLICY_BLOCKED", "Malformed target URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new SafeFetchError("POLICY_BLOCKED", "Only HTTPS URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new SafeFetchError("POLICY_BLOCKED", "Embedded URL credentials are forbidden.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(hostname)) {
    throw new SafeFetchError(
      "POLICY_BLOCKED",
      `Target host '${hostname}' is not in the connector allowlist.`
    );
  }

  // If hostname itself is an IP literal, check it directly
  if (net.isIP(hostname) !== 0) {
    if (isDisallowedIpAddress(hostname)) {
      throw new SafeFetchError("POLICY_BLOCKED", "Private or loopback IP targets are blocked.");
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dnsLookup(hostname);
  } catch {
    throw new SafeFetchError("SOURCE_UNAVAILABLE", "DNS resolution failed for target host.");
  }

  if (!resolved || resolved.length === 0) {
    throw new SafeFetchError("SOURCE_UNAVAILABLE", "DNS resolution returned no addresses.");
  }

  for (const record of resolved) {
    if (isDisallowedIpAddress(record.address)) {
      throw new SafeFetchError(
        "POLICY_BLOCKED",
        "Target host resolved to a private, loopback, or link-local IP address."
      );
    }
  }

  return parsed;
}

function isAllowedContentType(
  actualHeader: string,
  expectedTypes: readonly string[]
): boolean {
  const mime = actualHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mime) return false;
  if (expectedTypes.includes(mime)) return true;
  if (mime.endsWith("+json") && expectedTypes.includes("application/json")) {
    return true;
  }
  return false;
}

async function readBodyWithLimit(
  response: Response,
  maxBytes: number
): Promise<string> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new SafeFetchError("POLICY_BLOCKED", "Response exceeded maximum allowed size.");
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new SafeFetchError("POLICY_BLOCKED", "Response exceeded maximum allowed size.");
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SafeFetchError("POLICY_BLOCKED", "Response exceeded maximum allowed size.");
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

/**
 * SSRF-hardened HTTPS JSON fetch for allowlisted connectors:
 * - HTTPS-only + compile-time host allowlist
 * - DNS private/loopback/link-local/ULA IP blocking on every hop
 * - Manual redirect validation capped at maxRedirects (default 3)
 * - Content-Type enforcement + 1MB max response size + hard 30s timeout
 */
export async function safeFetchJson<T = unknown>(
  url: string,
  options: SafeFetchOptions
): Promise<SafeFetchResult<T>> {
  const allowedHosts = new Set(options.allowedHosts.map((h) => h.toLowerCase()));
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS);
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = Math.min(options.maxRedirects ?? DEFAULT_MAX_REDIRECTS, DEFAULT_MAX_REDIRECTS);
  const expectedContentTypes = options.expectedContentTypes ?? [
    "application/json",
    "application/rdap+json",
    "text/plain"
  ];
  const dnsLookup =
    options.dnsLookup ??
    (async (hostname: string) => dns.lookup(hostname, { all: true }));
  const fetchImpl = options.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = url;
    let redirectsRemaining = maxRedirects;

    while (true) {
      const validatedUrl = await validateHopUrl(currentUrl, allowedHosts, dnsLookup);

      let response: Response;
      try {
        response = await fetchImpl(validatedUrl.toString(), {
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": "PHANTOM-Exposure-Scanner/1.0",
            ...options.headers
          },
          redirect: "manual",
          signal: controller.signal
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new SafeFetchError("TIMEOUT", "Upstream connector request timed out.");
        }
        throw new SafeFetchError("SOURCE_UNAVAILABLE", "Upstream connector request failed.");
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        if (redirectsRemaining <= 0) {
          throw new SafeFetchError("POLICY_BLOCKED", "Maximum redirect limit exceeded.");
        }
        const location = response.headers.get("location");
        if (!location) {
          throw new SafeFetchError("SOURCE_UNAVAILABLE", "Redirect response missing Location header.");
        }
        currentUrl = new URL(location, validatedUrl).toString();
        redirectsRemaining--;
        continue;
      }

      if (response.status === 429) {
        const retryHeader = response.headers.get("retry-after");
        const retryAfter = retryHeader ? Number(retryHeader) : undefined;
        throw new SafeFetchError(
          "RATE_LIMITED",
          "Upstream source rate limit reached.",
          Number.isFinite(retryAfter) ? retryAfter : undefined
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new SafeFetchError("AUTH_CONFIGURATION", "Upstream source rejected authentication.");
      }

      if (response.status === 404) {
        return {
          status: 404,
          data: null as T,
          finalUrl: validatedUrl.toString(),
          contentType: response.headers.get("content-type") ?? "application/json"
        };
      }

      if (response.status < 200 || response.status >= 300) {
        throw new SafeFetchError(
          "SOURCE_UNAVAILABLE",
          `Upstream source returned HTTP ${response.status}.`
        );
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!isAllowedContentType(contentType, expectedContentTypes)) {
        throw new SafeFetchError(
          "PARSE_FAILED",
          "Upstream response had an unexpected Content-Type."
        );
      }

      const rawBody = await readBodyWithLimit(response, maxBytes);
      let parsedData: T;
      try {
        parsedData = JSON.parse(rawBody) as T;
      } catch {
        throw new SafeFetchError("PARSE_FAILED", "Upstream response was not valid JSON.");
      }

      return {
        status: response.status,
        data: parsedData,
        finalUrl: validatedUrl.toString(),
        contentType
      };
    }
  } finally {
    clearTimeout(timer);
  }
}
