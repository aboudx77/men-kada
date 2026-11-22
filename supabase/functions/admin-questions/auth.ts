/**
 * auth.ts
 * Production authentication and authorization module for Men Kada Supabase Edge Functions.
 * 
 * Enforces:
 * 1. CLERK_ISSUER configuration pinning and pre-fetch issuer verification (SSRF prevention).
 * 2. Cryptographic signature verification using Clerk's JWKS and RS256 algorithm.
 * 3. Token expiration (exp) and not-before (nbf) claim verification.
 * 4. CLERK_AUTHORIZED_PARTIES exact origin allowlist verification (azp claim check).
 * 5. ADMIN_USER_IDS server-side allowlist verification (sub claim check).
 * 6. Fail-closed error handling without secret or token leakage.
 */

import * as jose from "https://esm.sh/jose@5.9.6";

export interface AuthResult {
  authorized: boolean;
  userId?: string;
  azp?: string;
  error?: string;
  status?: number;
}

export interface AuthenticateAdminOptions {
  /**
   * Custom JWKS key resolver for local/deterministic testing.
   * If omitted, defaults to remote JWKS fetched from `${configuredIssuer}/.well-known/jwks.json`.
   */
  jwks?: jose.JWTVerifyGetKey;
  /**
   * Custom environment dictionary for deterministic unit testing.
   * If omitted, defaults to reading from `Deno.env`.
   */
  env?: Record<string, string>;
}

/**
 * Canonicalizes an issuer URL by trimming whitespace, verifying HTTPS, and stripping trailing slashes.
 */
export function normalizeIssuer(rawUrl: unknown): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("https://")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Module-level cache for remote JWKS resolvers, keyed by canonical issuer URL.
 * Preserves in-memory JWKS caching across warm Edge Function invocations,
 * preventing repeated network fetches to Clerk while isolating different issuers.
 */
const remoteJwksCache = new Map<string, jose.JWTVerifyGetKey>();

export function getRemoteJwksResolver(issuer: string): jose.JWTVerifyGetKey {
  let resolver = remoteJwksCache.get(issuer);
  if (!resolver) {
    const jwksUrl = new URL(`${issuer}/.well-known/jwks.json`);
    resolver = jose.createRemoteJWKSet(jwksUrl);
    remoteJwksCache.set(issuer, resolver);
  }
  return resolver;
}

/**
 * Resets the remote JWKS resolver cache. Used in testing to guarantee clean state.
 */
export function clearRemoteJwksCache(): void {
  remoteJwksCache.clear();
}

/**
 * Parses and validates comma-separated admin user IDs from server environment.
 */
export function parseAdminUserIds(rawConfig: string | null | undefined): string[] {
  if (!rawConfig || typeof rawConfig !== "string") return [];
  return rawConfig
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parses and strictly validates the CLERK_AUTHORIZED_PARTIES server configuration string.
 *
 * Rules:
 * - Must be a non-empty string.
 * - Each comma-separated entry is trimmed.
 * - Empty entries (e.g. double commas, trailing commas) are strictly rejected.
 * - Each entry must be a valid http: or https: origin without path, query, or hash.
 * - Wildcards (*) are strictly rejected.
 *
 * @param rawConfig Comma-separated list of approved frontend origins
 * @returns Parsing result containing canonical origins or failure reason
 */
export function parseAuthorizedParties(
  rawConfig: string | null | undefined
): { valid: boolean; parties: string[]; error?: string } {
  if (!rawConfig || typeof rawConfig !== "string" || !rawConfig.trim()) {
    return { valid: false, parties: [], error: "CLERK_AUTHORIZED_PARTIES configuration is missing or empty." };
  }

  const rawEntries = rawConfig.split(",");
  const parties: string[] = [];

  for (const rawEntry of rawEntries) {
    const trimmed = rawEntry.trim();
    if (!trimmed) {
      return { valid: false, parties: [], error: "CLERK_AUTHORIZED_PARTIES contains an empty origin entry." };
    }

    try {
      const url = new URL(trimmed);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        return {
          valid: false,
          parties: [],
          error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" must use http or https protocol.`,
        };
      }
      if (url.pathname !== "" && url.pathname !== "/") {
        return {
          valid: false,
          parties: [],
          error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" must be an origin without a path.`,
        };
      }
      if (url.search || url.hash) {
        return {
          valid: false,
          parties: [],
          error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" must not contain query parameters or fragments.`,
        };
      }
      if (trimmed.includes("*")) {
        return {
          valid: false,
          parties: [],
          error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" contains wildcard which is not permitted.`,
        };
      }

      // Canonical origin format: scheme://host[:port] (lowercase, no trailing slash)
      const canonicalOrigin = url.origin;
      if (!parties.includes(canonicalOrigin)) {
        parties.push(canonicalOrigin);
      }
    } catch {
      return {
        valid: false,
        parties: [],
        error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" is not a valid URL origin.`,
      };
    }
  }

  if (parties.length === 0) {
    return { valid: false, parties: [], error: "CLERK_AUTHORIZED_PARTIES contains no valid origins." };
  }

  return { valid: true, parties };
}

/**
 * Validates the verified JWT payload's `azp` (Authorized Party) claim against the allowlist.
 *
 * Rules:
 * - azp claim must be present and must be a string.
 * - Exact origin matching is enforced. No wildcard, prefix, or suffix matching is allowed.
 */
export function validateAuthorizedParty(
  azpClaim: unknown,
  allowedParties: string[]
): { authorized: boolean; error?: string } {
  if (!azpClaim) {
    return { authorized: false, error: "Access denied: Token missing authorized party (azp) claim." };
  }
  if (typeof azpClaim !== "string") {
    return { authorized: false, error: "Access denied: Malformed authorized party (azp) claim." };
  }

  const trimmedAzp = azpClaim.trim();
  let canonicalAzp = trimmedAzp;
  try {
    const url = new URL(trimmedAzp);
    canonicalAzp = url.origin;
  } catch {
    // Non-URL string, fall back to exact comparison
    canonicalAzp = trimmedAzp;
  }

  if (!allowedParties.includes(canonicalAzp) && !allowedParties.includes(trimmedAzp)) {
    return { authorized: false, error: "Access denied: Unauthorized party origin." };
  }

  return { authorized: true };
}

/**
 * Authenticates and authorizes an incoming administrative request.
 *
 * Executes full verification chain:
 * 1. Checks server environment variables (CLERK_ISSUER, CLERK_AUTHORIZED_PARTIES, ADMIN_USER_IDS).
 * 2. Parses Bearer token from Authorization header.
 * 3. Inspects unverified token claims to ensure `iss` exactly matches pinned `CLERK_ISSUER`.
 * 4. Verifies cryptographic signature using Clerk JWKS and enforces RS256 algorithm.
 * 5. Verifies time claims (`exp` and `nbf`).
 * 6. Validates `azp` claim against `CLERK_AUTHORIZED_PARTIES` allowlist.
 * 7. Validates `sub` claim against `ADMIN_USER_IDS` allowlist.
 *
 * Fails closed on any violation or missing configuration.
 */
export async function authenticateAdmin(
  req: Request,
  options?: AuthenticateAdminOptions
): Promise<AuthResult> {
  const getEnv = (key: string): string => {
    if (options?.env) return options.env[key] || "";
    try {
      // @ts-ignore Deno global
      return typeof Deno !== "undefined" && Deno.env ? Deno.env.get(key) || "" : "";
    } catch {
      return "";
    }
  };

  // 1. Verify server environment configuration
  const clerkIssuerRaw = getEnv("CLERK_ISSUER");
  const configuredIssuer = normalizeIssuer(clerkIssuerRaw);
  if (!configuredIssuer) {
    console.error("CLERK_ISSUER secret is missing, invalid, or non-HTTPS on the server.");
    return {
      authorized: false,
      error: "Server configuration error: Trusted authentication issuer (CLERK_ISSUER) is not configured.",
      status: 503,
    };
  }

  const authPartiesRaw = getEnv("CLERK_AUTHORIZED_PARTIES");
  const parsedParties = parseAuthorizedParties(authPartiesRaw);
  if (!parsedParties.valid || parsedParties.parties.length === 0) {
    console.error("CLERK_AUTHORIZED_PARTIES configuration error:", parsedParties.error);
    return {
      authorized: false,
      error: `Server configuration error: ${parsedParties.error || "CLERK_AUTHORIZED_PARTIES is not configured."}`,
      status: 503,
    };
  }

  const adminAllowlistRaw = getEnv("ADMIN_USER_IDS");
  const allowedAdminIds = parseAdminUserIds(adminAllowlistRaw);
  if (allowedAdminIds.length === 0) {
    console.error("ADMIN_USER_IDS secret is not configured on the server.");
    return {
      authorized: false,
      error: "Server configuration error: Administrator allowlist (ADMIN_USER_IDS) is not configured.",
      status: 503,
    };
  }

  // 2. Validate Authorization header
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return {
      authorized: false,
      error: "Missing or malformed Authorization header. Bearer token required.",
      status: 401,
    };
  }

  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return { authorized: false, error: "Empty Bearer token.", status: 401 };
  }

  try {
    const clientOrigin = req.headers.get("Origin") || "none";

    // 3. Inspect unverified token claims to check issuer BEFORE fetching any JWKS (SSRF protection)
    let unverifiedClaims: Record<string, unknown>;
    try {
      unverifiedClaims = jose.decodeJwt(token);
    } catch {
      console.warn(`[SECURITY AUDIT] Malformed JWT attempt: origin=${clientOrigin}`);
      return { authorized: false, error: "Malformed JWT token.", status: 401 };
    }

    const tokenIss = normalizeIssuer(typeof unverifiedClaims.iss === "string" ? unverifiedClaims.iss : "");
    if (!tokenIss || tokenIss !== configuredIssuer) {
      console.warn(`[SECURITY AUDIT] Untrusted token issuer attempt: issuer=${unverifiedClaims.iss || "none"}, origin=${clientOrigin}`);
      return { authorized: false, error: "Invalid token issuer claim.", status: 401 };
    }

    // 4. Resolve JWKS: use custom resolver if provided (in unit tests) or get cached resolver for pinned issuer
    let JWKS: jose.JWTVerifyGetKey;
    if (options?.jwks) {
      JWKS = options.jwks;
    } else {
      JWKS = getRemoteJwksResolver(configuredIssuer);
    }

    // 5. Cryptographically verify signature, RS256 algorithm, issuer, expiration, and nbf
    const { payload } = await jose.jwtVerify(token, JWKS, {
      issuer: configuredIssuer,
      algorithms: ["RS256"],
    });

    // 6. Authorize Party Origin (azp claim check)
    const azpResult = validateAuthorizedParty(payload.azp, parsedParties.parties);
    if (!azpResult.authorized) {
      console.warn(`[SECURITY AUDIT] Unauthorized party origin attempt: azp=${payload.azp || "none"}, origin=${clientOrigin}`);
      return { authorized: false, error: azpResult.error, status: 403 };
    }

    // 7. Authorize Administrator Subject (sub claim check)
    const userId = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!userId) {
      console.warn(`[SECURITY AUDIT] Token missing valid subject claim: origin=${clientOrigin}`);
      return { authorized: false, error: "Token missing valid subject claim.", status: 401 };
    }

    if (!allowedAdminIds.includes(userId)) {
      console.warn(`[SECURITY AUDIT] Unauthorized admin user access attempt: userId=${userId}, azp=${payload.azp || "none"}, origin=${clientOrigin}`);
      return { authorized: false, error: "Access denied: User is not an authorized administrator.", status: 403 };
    }

    return { authorized: true, userId, azp: String(payload.azp) };
  } catch (err: unknown) {
    const clientOrigin = req.headers.get("Origin") || "none";
    const message = err instanceof Error ? err.message : "Token verification failed";
    console.warn(`[SECURITY AUDIT] Clerk token verification rejected: reason="${message}", origin=${clientOrigin}`);
    return { authorized: false, error: `Authentication failed: ${message}`, status: 401 };
  }
}
