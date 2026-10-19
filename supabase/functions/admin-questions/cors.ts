/**
 * cors.ts
 * 
 * Production-conscious CORS origin allowlist parser, origin matcher, and header generator
 * for Men Kada Supabase Edge Functions.
 * 
 * Security rules:
 * 1. Dedicated CORS_ALLOWED_ORIGINS environment variable.
 * 2. Comma-separated list of exact origins (scheme + host + optional port).
 * 3. Exact matching only: rejects wildcards (*), substring matching, suffix spoofing, and regex.
 * 4. Rejects origins containing paths (/admin), trailing slashes, query strings (?), or fragments (#).
 * 5. Fails closed: missing, empty, or malformed configuration yields no allowed origins and never falls back to '*'.
 * 6. Emits 'Vary: Origin' to prevent caching confusion across multiple origins.
 * 7. Never emits 'Access-Control-Allow-Origin: *'.
 */

export interface CorsConfigResult {
  valid: boolean;
  origins: string[];
  error?: string;
}

export const ALLOWED_CORS_METHODS = "GET, POST, PUT, DELETE, OPTIONS";
export const ALLOWED_CORS_HEADERS = "Authorization, Content-Type, X-Client-Info, apikey";
export const CORS_MAX_AGE = "86400";

/**
 * Parses and strictly validates the CORS_ALLOWED_ORIGINS configuration string.
 *
 * Rules:
 * - Must be a non-empty string.
 * - Each comma-separated entry is trimmed.
 * - Empty entries (e.g. double commas, trailing commas) are strictly rejected.
 * - Each entry must be a valid http: or https: origin without path, query, or hash.
 * - Trailing slashes are strictly rejected.
 * - Wildcards (*) are strictly rejected.
 * - Malformed values fail closed rather than normalizing into trusted origins.
 */
export interface ParseCorsOptions {
  disallowLocalhost?: boolean;
}

/**
 * Checks whether a canonical origin is a local development host (localhost or loopback IP).
 */
export function isLocalhostOrigin(origin: string): boolean {
  if (!origin || typeof origin !== "string") return false;
  try {
    const url = new URL(origin);
    const host = url.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Checks whether the environment mode explicitly identifies a development, test, or local environment.
 * Any other value (including undefined, empty, "production", "prod", "staging", etc.) is treated
 * as non-development, meaning fail-closed policy applies and localhost origins will be disallowed.
 */
export function isExplicitDevEnvironment(env?: string | null): boolean {
  if (!env || typeof env !== "string") return false;
  const normalized = env.toLowerCase().trim();
  return normalized === "development" || normalized === "dev" || normalized === "test" || normalized === "local";
}

export function parseCorsAllowedOrigins(
  rawConfig: string | null | undefined,
  options?: ParseCorsOptions
): CorsConfigResult {
  if (!rawConfig || typeof rawConfig !== "string" || !rawConfig.trim()) {
    return {
      valid: false,
      origins: [],
      error: "CORS_ALLOWED_ORIGINS configuration is missing or empty.",
    };
  }

  const rawEntries = rawConfig.split(",");
  const rawOrigins: string[] = [];

  for (const rawEntry of rawEntries) {
    const trimmed = rawEntry.trim();
    if (!trimmed) {
      return {
        valid: false,
        origins: [],
        error: "CORS_ALLOWED_ORIGINS contains an empty origin entry.",
      };
    }

    if (trimmed.includes("*")) {
      return {
        valid: false,
        origins: [],
        error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" contains wildcard which is not permitted.`,
      };
    }

    if (trimmed.endsWith("/")) {
      return {
        valid: false,
        origins: [],
        error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" must not contain a trailing slash.`,
      };
    }

    try {
      const url = new URL(trimmed);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        return {
          valid: false,
          origins: [],
          error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" must use http or https protocol.`,
        };
      }
      if (url.pathname !== "" && url.pathname !== "/") {
        return {
          valid: false,
          origins: [],
          error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" must be an origin without a path.`,
        };
      }
      if (url.search || url.hash) {
        return {
          valid: false,
          origins: [],
          error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" must not contain query parameters or fragments.`,
        };
      }

      // Canonical origin format: scheme://host[:port] (lowercase, no trailing slash)
      const canonicalOrigin = url.origin;
      if (trimmed.toLowerCase() !== canonicalOrigin) {
        return {
          valid: false,
          origins: [],
          error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" is not in canonical origin format.`,
        };
      }

      if (!rawOrigins.includes(canonicalOrigin)) {
        rawOrigins.push(canonicalOrigin);
      }
    } catch {
      return {
        valid: false,
        origins: [],
        error: `CORS_ALLOWED_ORIGINS entry "${trimmed}" is not a valid URL origin.`,
      };
    }
  }

  let origins = rawOrigins;
  if (options?.disallowLocalhost) {
    origins = origins.filter((o) => !isLocalhostOrigin(o));
  }

  if (origins.length === 0) {
    return {
      valid: false,
      origins: [],
      error: options?.disallowLocalhost && rawOrigins.length > 0
        ? "CORS_ALLOWED_ORIGINS contains no valid origins after filtering disallowed localhost origins in non-development environment."
        : "CORS_ALLOWED_ORIGINS contains no valid origins.",
    };
  }

  return { valid: true, origins };
}

/**
 * Checks whether an incoming request Origin is strictly allowed.
 * Enforces exact string matching against the parsed origins list.
 *
 * @param requestOrigin Value of the incoming Origin header
 * @param allowedOrigins List of approved canonical origins
 * @returns boolean
 */
export function isOriginAllowed(
  requestOrigin: string | null | undefined,
  allowedOrigins: string[]
): boolean {
  if (!requestOrigin || typeof requestOrigin !== "string") {
    return false;
  }
  const trimmed = requestOrigin.trim();
  if (!trimmed || trimmed === "null") return false;

  // Exact matching only. No substring, prefix, suffix, or wildcard match.
  return allowedOrigins.includes(trimmed);
}

/**
 * Generates CORS headers for a request.
 * - Always includes 'Vary: Origin'.
 * - If the requesting origin is allowed, returns exact origin in 'Access-Control-Allow-Origin'.
 * - Never returns wildcard '*'.
 * - Omits 'Access-Control-Allow-Origin' if origin is null, disallowed, or unlisted.
 *
 * @param requestOrigin Incoming Origin header (or null)
 * @param isAllowed Whether the requesting origin matched the allowlist
 * @returns Headers dictionary
 */
export function buildCorsHeaders(
  requestOrigin: string | null | undefined,
  isAllowed: boolean
): Record<string, string> {
  const headers: Record<string, string> = {
    "Vary": "Origin",
  };

  if (requestOrigin && isAllowed) {
    headers["Access-Control-Allow-Origin"] = requestOrigin.trim();
    headers["Access-Control-Allow-Methods"] = ALLOWED_CORS_METHODS;
    headers["Access-Control-Allow-Headers"] = ALLOWED_CORS_HEADERS;
    headers["Access-Control-Max-Age"] = CORS_MAX_AGE;
  }

  return headers;
}
