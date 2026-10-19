/**
 * auth.test.ts
 * 
 * Native Deno unit tests exercising the actual production authentication module (auth.ts).
 * 
 * Tests:
 * 1. Origin allowlist parser (parseAuthorizedParties) and azp validator (validateAuthorizedParty).
 * 2. Issuer pinning and pre-fetch SSRF rejection.
 * 3. Cryptographic RS256 signature verification via local JWKS.
 * 4. Token expiration (exp) and future not-before (nbf) enforcement.
 * 5. Server configuration fail-closed behavior (CLERK_ISSUER, CLERK_AUTHORIZED_PARTIES, ADMIN_USER_IDS).
 * 6. Clerk azp origin allowlist enforcement.
 * 7. ADMIN_USER_IDS administrator allowlist enforcement.
 * 8. Privileged operation boundary guarantee: unauthorized requests NEVER reach the database client.
 */

import { assertEquals, assert } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import * as jose from "https://esm.sh/jose@5.9.6";
import {
  authenticateAdmin,
  parseAuthorizedParties,
  validateAuthorizedParty,
  normalizeIssuer,
  parseAdminUserIds,
  getRemoteJwksResolver,
  clearRemoteJwksCache,
} from "./auth.ts";
import {
  parseCorsAllowedOrigins,
  isOriginAllowed,
  buildCorsHeaders,
  ALLOWED_CORS_METHODS,
  ALLOWED_CORS_HEADERS,
  CORS_MAX_AGE,
  isExplicitDevEnvironment,
} from "./cors.ts";
import { handleAdminQuestions, normalizeArabicText, isUniqueViolation } from "./index.ts";


// =============================================================================
// Local Cryptographic Test Setup (Deterministic, Offline, Zero-Secret)
// =============================================================================

// Generate trusted RSA key pair for testing
const { publicKey, privateKey } = await jose.generateKeyPair("RS256");
const publicJwk = await jose.exportJWK(publicKey);
publicJwk.kid = "test-clerk-key-1";
publicJwk.alg = "RS256";
publicJwk.use = "sig";

// Local JWKS resolver (mirrors Clerk's /.well-known/jwks.json offline)
const testJwks = jose.createLocalJWKSet({
  keys: [publicJwk],
});

// Generate attacker RSA key pair to test signature forgery
const { privateKey: attackerPrivateKey } = await jose.generateKeyPair("RS256");

// Test constants
const TEST_ISSUER = "https://clerk.trusted-test.org";
const TEST_ADMIN_ID = "user_admin_trusted_1";
const TEST_NON_ADMIN_ID = "user_normal_player_9";
const TEST_AZP = "https://frontend.trusted-test.org";

const DEFAULT_TEST_ENV: Record<string, string> = {
  CLERK_ISSUER: TEST_ISSUER,
  CLERK_AUTHORIZED_PARTIES: `${TEST_AZP},https://secondary.trusted-test.org`,
  ADMIN_USER_IDS: `${TEST_ADMIN_ID},user_admin_trusted_2`,
};

interface CreateTokenOptions {
  sub?: string;
  iss?: string;
  azp?: unknown;
  exp?: string | number;
  nbf?: string | number;
  signingKey?: jose.KeyLike;
  kid?: string;
  omitAzp?: boolean;
}

async function createTestJwt(options: CreateTokenOptions = {}): Promise<string> {
  const {
    sub = TEST_ADMIN_ID,
    iss = TEST_ISSUER,
    azp = TEST_AZP,
    exp = "1h",
    nbf,
    signingKey = privateKey,
    kid = "test-clerk-key-1",
    omitAzp = false,
  } = options;

  const payload: Record<string, unknown> = { sub };
  if (!omitAzp && azp !== undefined) {
    payload.azp = azp;
  }

  let jwt = new jose.SignJWT(payload)
    .setProtectedHeader({ alg: "RS256", kid })
    .setIssuer(iss)
    .setIssuedAt();

  if (typeof exp === "number") {
    jwt = jwt.setExpirationTime(exp);
  } else if (typeof exp === "string") {
    jwt = jwt.setExpirationTime(exp);
  }

  if (typeof nbf === "number") {
    jwt = jwt.setNotBefore(nbf);
  } else if (typeof nbf === "string") {
    jwt = jwt.setNotBefore(nbf);
  }

  return await jwt.sign(signingKey);
}

function createTestRequest(authHeaderValue?: string): Request {
  const headers = new Headers();
  if (authHeaderValue !== undefined) {
    headers.set("Authorization", authHeaderValue);
  }
  return new Request("https://supabase.edge.local/admin-questions", {
    method: "GET",
    headers,
  });
}

// =============================================================================
// Task 1 Tests: parseAuthorizedParties & validateAuthorizedParty Unit Tests
// =============================================================================

Deno.test("Task 1 - parseAuthorizedParties: Rejects missing, null, undefined, or empty configurations", () => {
  const r1 = parseAuthorizedParties(undefined);
  assertEquals(r1.valid, false);
  assert(r1.error?.includes("missing or empty"));

  const r2 = parseAuthorizedParties(null);
  assertEquals(r2.valid, false);

  const r3 = parseAuthorizedParties("");
  assertEquals(r3.valid, false);

  const r4 = parseAuthorizedParties("   ");
  assertEquals(r4.valid, false);
});

Deno.test("Task 1 - parseAuthorizedParties: Rejects configurations with empty entries (double commas, trailing commas)", () => {
  const r1 = parseAuthorizedParties("https://app1.example, ,https://app2.example");
  assertEquals(r1.valid, false);
  assert(r1.error?.includes("empty origin entry"));

  const r2 = parseAuthorizedParties("https://app1.example,");
  assertEquals(r2.valid, false);
  assert(r2.error?.includes("empty origin entry"));

  const r3 = parseAuthorizedParties(",https://app1.example");
  assertEquals(r3.valid, false);
  assert(r3.error?.includes("empty origin entry"));
});

Deno.test("Task 1 - parseAuthorizedParties: Rejects malformed URL entries, paths, queries, fragments, and non-http/https schemes", () => {
  // Non-URL
  const r1 = parseAuthorizedParties("not-a-valid-url");
  assertEquals(r1.valid, false);
  assert(r1.error?.includes("not a valid URL origin"));

  // Non-http(s) scheme
  const r2 = parseAuthorizedParties("ftp://app.example");
  assertEquals(r2.valid, false);
  assert(r2.error?.includes("must use http or https"));

  // URL containing path
  const r3 = parseAuthorizedParties("https://app.example/some-path");
  assertEquals(r3.valid, false);
  assert(r3.error?.includes("must be an origin without a path"));

  // URL containing query
  const r4 = parseAuthorizedParties("https://app.example?token=123");
  assertEquals(r4.valid, false);
  assert(r4.error?.includes("must not contain query parameters"));

  // URL containing hash fragment
  const r5 = parseAuthorizedParties("https://app.example#heading");
  assertEquals(r5.valid, false);
  assert(r5.error?.includes("must not contain query parameters or fragments"));

  // Wildcard origins
  const r6 = parseAuthorizedParties("https://*.example.com");
  assertEquals(r6.valid, false);
  assert(r6.error?.includes("wildcard which is not permitted"));
});

Deno.test("Task 1 - parseAuthorizedParties: Successfully parses single and multiple valid origins with trimming and deduplication", () => {
  const r1 = parseAuthorizedParties("https://frontend.men-kada.com");
  assertEquals(r1.valid, true);
  assertEquals(r1.parties, ["https://frontend.men-kada.com"]);

  // Multiple entries with spaces and trailing slash on origin
  const r2 = parseAuthorizedParties(" https://app1.example.com/ ,  https://app2.example.com  ");
  assertEquals(r2.valid, true);
  assertEquals(r2.parties, ["https://app1.example.com", "https://app2.example.com"]);

  // Deduplication
  const r3 = parseAuthorizedParties("https://app1.example.com, https://app1.example.com");
  assertEquals(r3.valid, true);
  assertEquals(r3.parties, ["https://app1.example.com"]);
});

Deno.test("Task 1 - validateAuthorizedParty: Missing or non-string azp claims are rejected", () => {
  const allowed = ["https://app.example.com"];

  // Missing azp
  const r1 = validateAuthorizedParty(undefined, allowed);
  assertEquals(r1.authorized, false);
  assert(r1.error?.includes("missing authorized party"));

  const r2 = validateAuthorizedParty(null, allowed);
  assertEquals(r2.authorized, false);

  const r3 = validateAuthorizedParty("", allowed);
  assertEquals(r3.authorized, false);

  // Non-string azp
  const r4 = validateAuthorizedParty(12345, allowed);
  assertEquals(r4.authorized, false);
  assert(r4.error?.includes("Malformed authorized party"));

  const r5 = validateAuthorizedParty({ origin: "https://app.example.com" }, allowed);
  assertEquals(r5.authorized, false);
});

Deno.test("Task 1 - validateAuthorizedParty: Exact matching vs. unapproved and suffix-manipulated origins", () => {
  const allowed = ["https://approved-frontend.example", "https://admin.example.com:8080"];

  // Exact matches
  const r1 = validateAuthorizedParty("https://approved-frontend.example", allowed);
  assertEquals(r1.authorized, true);

  const r2 = validateAuthorizedParty("https://admin.example.com:8080", allowed);
  assertEquals(r2.authorized, true);

  // Unapproved completely
  const r3 = validateAuthorizedParty("https://attacker.example", allowed);
  assertEquals(r3.authorized, false);
  assert(r3.error?.includes("Unauthorized party origin"));

  // Suffix-added spoofing attempt (https://approved-frontend.example.attacker.com)
  const r4 = validateAuthorizedParty("https://approved-frontend.example.attacker.com", allowed);
  assertEquals(r4.authorized, false);

  // Subdomain spoofing attempt (https://evil.approved-frontend.example)
  const r5 = validateAuthorizedParty("https://evil.approved-frontend.example", allowed);
  assertEquals(r5.authorized, false);

  // Scheme downgrade (http:// instead of https://)
  const r6 = validateAuthorizedParty("http://approved-frontend.example", allowed);
  assertEquals(r6.authorized, false);

  // Port mismatch
  const r7 = validateAuthorizedParty("https://admin.example.com", allowed);
  assertEquals(r7.authorized, false);
});

// =============================================================================
// Task 2 Tests: Production authenticateAdmin() Execution in Deno
// =============================================================================

Deno.test("Production Auth: Valid token for allowlisted admin with approved azp succeeds", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    azp: TEST_AZP,
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, true);
  assertEquals(result.userId, TEST_ADMIN_ID);
  assertEquals(result.azp, TEST_AZP);
});

Deno.test("Production Auth: Validly signed token for non-admin user is rejected with 403", async () => {
  const token = await createTestJwt({
    sub: TEST_NON_ADMIN_ID,
    azp: TEST_AZP,
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 403);
  assert(result.error?.includes("not an authorized administrator"));
});

Deno.test("Production Auth: Token with forged signature is rejected with 401", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    azp: TEST_AZP,
    signingKey: attackerPrivateKey, // Signed with attacker key
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 401);
  assert(result.error?.includes("signature verification failed"));
});

Deno.test("Production Auth: Token with mismatched issuer is rejected with 401", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    iss: "https://clerk.different-tenant.com",
    azp: TEST_AZP,
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 401);
  assertEquals(result.error, "Invalid token issuer claim.");
});

Deno.test("Production Auth: Expired token is rejected with 401", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    azp: TEST_AZP,
    exp: Math.floor(Date.now() / 1000) - 120, // 2 minutes ago
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 401);
  assert(result.error?.includes("timestamp check failed"));
});

Deno.test("Production Auth: Token with future nbf (not-before) is rejected with 401", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    azp: TEST_AZP,
    nbf: Math.floor(Date.now() / 1000) + 3600, // 1 hour in future
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 401);
  assert(result.error?.includes("timestamp check failed") || result.error?.includes("not active yet"));
});

Deno.test("Production Auth: Attempted attacker-controlled issuer rejected before JWKS verification", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    iss: "https://evil-attacker-site.com",
    azp: TEST_AZP,
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 401);
  assertEquals(result.error, "Invalid token issuer claim.");
});

Deno.test("Production Auth: Server fails closed with 503 if CLERK_ISSUER is missing or non-HTTPS", async () => {
  const token = await createTestJwt();
  const req = createTestRequest(`Bearer ${token}`);

  // Missing
  const r1 = await authenticateAdmin(req, {
    env: { ...DEFAULT_TEST_ENV, CLERK_ISSUER: "" },
    jwks: testJwks,
  });
  assertEquals(r1.authorized, false);
  assertEquals(r1.status, 503);
  assert(r1.error?.includes("CLERK_ISSUER"));

  // Non-HTTPS
  const r2 = await authenticateAdmin(req, {
    env: { ...DEFAULT_TEST_ENV, CLERK_ISSUER: "http://insecure-clerk.org" },
    jwks: testJwks,
  });
  assertEquals(r2.authorized, false);
  assertEquals(r2.status, 503);
});

Deno.test("Production Auth: Server fails closed with 503 if ADMIN_USER_IDS is missing or empty", async () => {
  const token = await createTestJwt();
  const req = createTestRequest(`Bearer ${token}`);

  const r = await authenticateAdmin(req, {
    env: { ...DEFAULT_TEST_ENV, ADMIN_USER_IDS: "" },
    jwks: testJwks,
  });
  assertEquals(r.authorized, false);
  assertEquals(r.status, 503);
  assert(r.error?.includes("ADMIN_USER_IDS"));
});

Deno.test("Production Auth: Server fails closed with 503 if CLERK_AUTHORIZED_PARTIES is missing or invalid", async () => {
  const token = await createTestJwt();
  const req = createTestRequest(`Bearer ${token}`);

  // Missing
  const r1 = await authenticateAdmin(req, {
    env: { ...DEFAULT_TEST_ENV, CLERK_AUTHORIZED_PARTIES: "" },
    jwks: testJwks,
  });
  assertEquals(r1.authorized, false);
  assertEquals(r1.status, 503);
  assert(r1.error?.includes("CLERK_AUTHORIZED_PARTIES"));

  // Malformed entry
  const r2 = await authenticateAdmin(req, {
    env: { ...DEFAULT_TEST_ENV, CLERK_AUTHORIZED_PARTIES: "https://valid.com,https://invalid.com/path-not-allowed" },
    jwks: testJwks,
  });
  assertEquals(r2.authorized, false);
  assertEquals(r2.status, 503);
  assert(r2.error?.includes("must be an origin without a path"));
});

Deno.test("Production Auth: Missing azp in admin token fails with 403", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    omitAzp: true,
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 403);
  assert(result.error?.includes("missing authorized party"));
});

Deno.test("Production Auth: Unapproved azp in admin token fails with 403", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    azp: "https://unapproved-frontend.org",
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 403);
  assert(result.error?.includes("Unauthorized party origin"));
});

Deno.test("Production Auth: Suffix-added spoofed azp in admin token fails with 403", async () => {
  const token = await createTestJwt({
    sub: TEST_ADMIN_ID,
    azp: `${TEST_AZP}.evil.attacker.com`,
  });

  const req = createTestRequest(`Bearer ${token}`);
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, false);
  assertEquals(result.status, 403);
  assert(result.error?.includes("Unauthorized party origin"));
});

// =============================================================================
// Security Boundary Test: Unauthorized requests NEVER invoke privileged operations
// =============================================================================

Deno.test("Security Boundary: Unauthorized requests are stopped before privileged database access", async () => {
  let privilegedDbClientCreated = false;
  let privilegedDbOperationExecuted = false;

  // Mock handler representing the Edge Function gateway
  async function edgeFunctionGateway(req: Request, env: Record<string, string>): Promise<Response> {
    const auth = await authenticateAdmin(req, { env, jwks: testJwks });
    if (!auth.authorized) {
      return new Response(JSON.stringify({ success: false, error: auth.error }), {
        status: auth.status || 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Privileged database section
    privilegedDbClientCreated = true;
    privilegedDbOperationExecuted = true;
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }

  // 1. Missing token
  privilegedDbClientCreated = false;
  privilegedDbOperationExecuted = false;
  const res1 = await edgeFunctionGateway(createTestRequest(), DEFAULT_TEST_ENV);
  assertEquals(res1.status, 401);
  assertEquals(privilegedDbClientCreated, false);
  assertEquals(privilegedDbOperationExecuted, false);

  // 2. Unapproved azp
  const unapprovedAzpToken = await createTestJwt({ azp: "https://rogue.example.com" });
  const res2 = await edgeFunctionGateway(createTestRequest(`Bearer ${unapprovedAzpToken}`), DEFAULT_TEST_ENV);
  assertEquals(res2.status, 403);
  assertEquals(privilegedDbClientCreated, false);
  assertEquals(privilegedDbOperationExecuted, false);

  // 3. Non-admin user
  const nonAdminToken = await createTestJwt({ sub: "user_regular_player" });
  const res3 = await edgeFunctionGateway(createTestRequest(`Bearer ${nonAdminToken}`), DEFAULT_TEST_ENV);
  assertEquals(res3.status, 403);
  assertEquals(privilegedDbClientCreated, false);
  assertEquals(privilegedDbOperationExecuted, false);

  // 4. Missing CLERK_AUTHORIZED_PARTIES configuration
  const validAdminToken = await createTestJwt();
  const res4 = await edgeFunctionGateway(createTestRequest(`Bearer ${validAdminToken}`), {
    ...DEFAULT_TEST_ENV,
    CLERK_AUTHORIZED_PARTIES: "",
  });
  assertEquals(res4.status, 503);
  assertEquals(privilegedDbClientCreated, false);
  assertEquals(privilegedDbOperationExecuted, false);

  // 5. Valid admin request reaches privileged database section
  const res5 = await edgeFunctionGateway(createTestRequest(`Bearer ${validAdminToken}`), DEFAULT_TEST_ENV);
  assertEquals(res5.status, 200);
  assertEquals(privilegedDbClientCreated, true);
  assertEquals(privilegedDbOperationExecuted, true);
});

// =============================================================================
// CORS Policy Tests (Deno Native)
// =============================================================================

Deno.test("CORS: parseCorsAllowedOrigins validates canonical origins and rejects malformed/wildcard", () => {
  // Valid single production origin
  const res1 = parseCorsAllowedOrigins("https://men-kada.vercel.app");
  assertEquals(res1.valid, true);
  assertEquals(res1.origins, ["https://men-kada.vercel.app"]);

  // Multiple origins with surrounding whitespace
  const res2 = parseCorsAllowedOrigins("  https://men-kada.vercel.app , http://localhost:5173  ");
  assertEquals(res2.valid, true);
  assertEquals(res2.origins, ["https://men-kada.vercel.app", "http://localhost:5173"]);

  // Missing or empty fails closed
  assertEquals(parseCorsAllowedOrigins(undefined).valid, false);
  assertEquals(parseCorsAllowedOrigins(null).valid, false);
  assertEquals(parseCorsAllowedOrigins("").valid, false);
  assertEquals(parseCorsAllowedOrigins("   ").valid, false);

  // Wildcard rejected
  assertEquals(parseCorsAllowedOrigins("*").valid, false);
  assertEquals(parseCorsAllowedOrigins("https://*.vercel.app").valid, false);

  // Path or trailing slash rejected
  assertEquals(parseCorsAllowedOrigins("https://men-kada.vercel.app/admin").valid, false);
  assertEquals(parseCorsAllowedOrigins("https://men-kada.vercel.app/").valid, false);

  // Query parameter or fragment rejected
  assertEquals(parseCorsAllowedOrigins("https://men-kada.vercel.app?q=1").valid, false);
  assertEquals(parseCorsAllowedOrigins("https://men-kada.vercel.app#frag").valid, false);

  // Non-http/https protocol rejected
  assertEquals(parseCorsAllowedOrigins("ftp://men-kada.vercel.app").valid, false);
});

Deno.test("CORS: isOriginAllowed strictly matches allowed origins and denies lookalikes", () => {
  const allowed = ["https://men-kada.vercel.app"];

  // Exact match allowed
  assertEquals(isOriginAllowed("https://men-kada.vercel.app", allowed), true);

  // Lookalike suffix-spoofing denied
  assertEquals(isOriginAllowed("https://men-kada.vercel.app.attacker.example", allowed), false);

  // Subdomain spoofing denied
  assertEquals(isOriginAllowed("https://attacker.men-kada.vercel.app", allowed), false);

  // Scheme or port mismatch denied
  assertEquals(isOriginAllowed("http://men-kada.vercel.app", allowed), false);
  assertEquals(isOriginAllowed("https://men-kada.vercel.app:8080", allowed), false);

  // Substring denied
  assertEquals(isOriginAllowed("https://men-kada.vercel", allowed), false);

  // Null, empty, undefined denied
  assertEquals(isOriginAllowed(null, allowed), false);
  assertEquals(isOriginAllowed(undefined, allowed), false);
  assertEquals(isOriginAllowed("", allowed), false);
  assertEquals(isOriginAllowed("null", allowed), false);
});

Deno.test("CORS: buildCorsHeaders emits exact origin, Vary: Origin, and omits allow-origin on denial", () => {
  const origin = "https://men-kada.vercel.app";

  // Allowed origin
  const allowedHeaders = buildCorsHeaders(origin, true);
  assertEquals(allowedHeaders["Access-Control-Allow-Origin"], "https://men-kada.vercel.app");
  assert(allowedHeaders["Access-Control-Allow-Origin"] !== "*");
  assertEquals(allowedHeaders["Vary"], "Origin");
  assertEquals(allowedHeaders["Access-Control-Allow-Methods"], ALLOWED_CORS_METHODS);
  assertEquals(allowedHeaders["Access-Control-Allow-Headers"], ALLOWED_CORS_HEADERS);
  assertEquals(allowedHeaders["Access-Control-Max-Age"], CORS_MAX_AGE);
  assertEquals(allowedHeaders["Access-Control-Allow-Credentials"], undefined);

  // Disallowed origin
  const deniedHeaders = buildCorsHeaders("https://attacker.example", false);
  assertEquals(deniedHeaders["Access-Control-Allow-Origin"], undefined);
  assertEquals(deniedHeaders["Vary"], "Origin");
});

Deno.test("CORS: isExplicitDevEnvironment identifies only explicit dev/test/local environments", () => {
  // Explicit development/test environments
  assertEquals(isExplicitDevEnvironment("development"), true);
  assertEquals(isExplicitDevEnvironment("DEVELOPMENT"), true);
  assertEquals(isExplicitDevEnvironment(" dev "), true);
  assertEquals(isExplicitDevEnvironment("test"), true);
  assertEquals(isExplicitDevEnvironment("local"), true);

  // Non-development or unknown environments (must return false -> fail-closed)
  assertEquals(isExplicitDevEnvironment("production"), false);
  assertEquals(isExplicitDevEnvironment("prod"), false);
  assertEquals(isExplicitDevEnvironment("staging"), false);
  assertEquals(isExplicitDevEnvironment("unknown"), false);
  assertEquals(isExplicitDevEnvironment(""), false);
  assertEquals(isExplicitDevEnvironment("   "), false);
  assertEquals(isExplicitDevEnvironment(undefined), false);
  assertEquals(isExplicitDevEnvironment(null), false);
});

Deno.test("CORS: parseCorsAllowedOrigins disallows localhost when disallowLocalhost is enabled", () => {
  // With disallowLocalhost = false (development default): localhost is allowed
  const devRes = parseCorsAllowedOrigins("https://men-kada.vercel.app,http://localhost:5173", { disallowLocalhost: false });
  assertEquals(devRes.valid, true);
  assertEquals(devRes.origins, ["https://men-kada.vercel.app", "http://localhost:5173"]);

  // With disallowLocalhost = true (non-development mode): localhost is filtered out
  const prodRes = parseCorsAllowedOrigins("https://men-kada.vercel.app,http://localhost:5173,http://127.0.0.1:5174", { disallowLocalhost: true });
  assertEquals(prodRes.valid, true);
  assertEquals(prodRes.origins, ["https://men-kada.vercel.app"]);

  // If only localhost origins were configured, fails closed in non-development mode
  const onlyLocalhostProd = parseCorsAllowedOrigins("http://localhost:5173", { disallowLocalhost: true });
  assertEquals(onlyLocalhostProd.valid, false);
  assertEquals(onlyLocalhostProd.origins, []);
});

Deno.test("CORS Fail-Safe Matrix in handleAdminQuestions: covers all 6 environment policy cases", async () => {
  const baseAllowlist = "https://men-kada.vercel.app,http://localhost:5173";

  // 1. Production mode with localhost in allowlist -> localhost rejected (403)
  const prodEnv = {
    ...DEFAULT_TEST_ENV,
    ENVIRONMENT: "production",
    CORS_ALLOWED_ORIGINS: baseAllowlist,
  };
  const prodLocalhostReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "http://localhost:5173" },
  });
  const prodLocalhostRes = await handleAdminQuestions(prodLocalhostReq, { env: prodEnv });
  assertEquals(prodLocalhostRes.status, 403, "Localhost must be rejected with 403 in production mode");
  assertEquals(prodLocalhostRes.headers.get("Access-Control-Allow-Origin"), null);

  // 2. Production mode with official Vercel origin -> accepted (204)
  const prodVercelReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "https://men-kada.vercel.app" },
  });
  const prodVercelRes = await handleAdminQuestions(prodVercelReq, { env: prodEnv });
  assertEquals(prodVercelRes.status, 204, "Official Vercel origin must be accepted with 204 in production mode");
  assertEquals(prodVercelRes.headers.get("Access-Control-Allow-Origin"), "https://men-kada.vercel.app");

  // 3. Missing ENVIRONMENT configuration with localhost in allowlist -> localhost rejected (403, fail-closed)
  const missingEnv = {
    ...DEFAULT_TEST_ENV,
    ENVIRONMENT: "",
    DENO_ENV: "",
    CORS_ALLOWED_ORIGINS: baseAllowlist,
  };
  const missingEnvLocalhostReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "http://localhost:5173" },
  });
  const missingEnvLocalhostRes = await handleAdminQuestions(missingEnvLocalhostReq, { env: missingEnv });
  assertEquals(missingEnvLocalhostRes.status, 403, "Localhost must be rejected with 403 when ENVIRONMENT is missing");
  assertEquals(missingEnvLocalhostRes.headers.get("Access-Control-Allow-Origin"), null);

  // 3b. Missing ENVIRONMENT with official Vercel origin -> accepted (204)
  const missingEnvVercelReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "https://men-kada.vercel.app" },
  });
  const missingEnvVercelRes = await handleAdminQuestions(missingEnvVercelReq, { env: missingEnv });
  assertEquals(missingEnvVercelRes.status, 204, "Official Vercel origin remains accepted even if ENVIRONMENT is missing");
  assertEquals(missingEnvVercelRes.headers.get("Access-Control-Allow-Origin"), "https://men-kada.vercel.app");

  // 4. Unknown ENVIRONMENT value with localhost in allowlist -> localhost rejected (403, fail-closed)
  const unknownEnv = {
    ...DEFAULT_TEST_ENV,
    ENVIRONMENT: "staging-preview",
    CORS_ALLOWED_ORIGINS: baseAllowlist,
  };
  const unknownEnvLocalhostReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "http://localhost:5173" },
  });
  const unknownEnvLocalhostRes = await handleAdminQuestions(unknownEnvLocalhostReq, { env: unknownEnv });
  assertEquals(unknownEnvLocalhostRes.status, 403, "Localhost must be rejected with 403 when ENVIRONMENT is unknown/unrecognized");
  assertEquals(unknownEnvLocalhostRes.headers.get("Access-Control-Allow-Origin"), null);

  // 5. Explicit development mode with localhost configured -> accepted (204)
  const devEnv = {
    ...DEFAULT_TEST_ENV,
    ENVIRONMENT: "development",
    CORS_ALLOWED_ORIGINS: baseAllowlist,
  };
  const devLocalhostReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "http://localhost:5173" },
  });
  const devLocalhostRes = await handleAdminQuestions(devLocalhostReq, { env: devEnv });
  assertEquals(devLocalhostRes.status, 204, "Localhost must be accepted with 204 in explicit development mode");
  assertEquals(devLocalhostRes.headers.get("Access-Control-Allow-Origin"), "http://localhost:5173");

  // 6. Unauthorized external origin -> rejected (403) across all environment configurations
  const attackerReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: { "Origin": "https://attacker.example" },
  });
  const attackerResProd = await handleAdminQuestions(attackerReq, { env: prodEnv });
  assertEquals(attackerResProd.status, 403, "Unauthorized origin must be rejected in production mode");
  assertEquals(attackerResProd.headers.get("Access-Control-Allow-Origin"), null);

  const attackerResDev = await handleAdminQuestions(attackerReq, { env: devEnv });
  assertEquals(attackerResDev.status, 403, "Unauthorized origin must be rejected even in development mode");
  assertEquals(attackerResDev.headers.get("Access-Control-Allow-Origin"), null);

  const attackerResMissing = await handleAdminQuestions(attackerReq, { env: missingEnv });
  assertEquals(attackerResMissing.status, 403, "Unauthorized origin must be rejected when ENVIRONMENT is missing");
  assertEquals(attackerResMissing.headers.get("Access-Control-Allow-Origin"), null);
});

// =============================================================================
// Production Edge Function Request Handler Tests (handleAdminQuestions)
// Directly exercises index.ts with isolated mock dependencies
// =============================================================================

function createMockSupabaseClient() {
  let invoked = false;
  let queryExecuted = false;

  const mockQueryBuilder: any = {
    select: (_columns: string, _opts?: unknown) => mockQueryBuilder,
    order: (_col: string, _opts?: unknown) => mockQueryBuilder,
    range: (_from: number, _to: number) => mockQueryBuilder,
    eq: (_col: string, _val: unknown) => mockQueryBuilder,
    then: (resolve: (val: unknown) => void) => {
      queryExecuted = true;
      resolve({
        data: [
          {
            id: 1,
            category: "مشاهير وشخصيات سورية",
            points: 200,
            question_text: "سؤال تجريبي",
            approved_answer: "إجابة معتمدة",
          },
        ],
        count: 1,
        error: null,
      });
    },
  };

  return {
    from: (_table: string) => {
      invoked = true;
      return mockQueryBuilder;
    },
    get isInvoked() {
      return invoked;
    },
    get isQueryExecuted() {
      return queryExecuted;
    },
    reset() {
      invoked = false;
      queryExecuted = false;
    },
  };
}

Deno.test("Production Handler: Preflight OPTIONS and actual requests via handleAdminQuestions", async () => {
  const corsEnv: Record<string, string> = {
    ...DEFAULT_TEST_ENV,
    CORS_ALLOWED_ORIGINS: "https://men-kada.vercel.app",
    SUPABASE_URL: "https://mock-project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "mock_service_role_key",
  };

  const mockDb = createMockSupabaseClient();
  const validAdminToken = await createTestJwt();

  // 1. OPTIONS from allowed origin: 204, headers present, neither auth nor Supabase client invoked
  mockDb.reset();
  const preflightReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: {
      "Origin": "https://men-kada.vercel.app",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "Authorization, Content-Type",
    },
  });
  const preflightRes = await handleAdminQuestions(preflightReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(preflightRes.status, 204);
  assertEquals(preflightRes.headers.get("Access-Control-Allow-Origin"), "https://men-kada.vercel.app");
  assertEquals(preflightRes.headers.get("Access-Control-Allow-Methods"), ALLOWED_CORS_METHODS);
  assertEquals(preflightRes.headers.get("Access-Control-Allow-Headers"), ALLOWED_CORS_HEADERS);
  assertEquals(preflightRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, false);

  // 2. OPTIONS from disallowed origin: 403, no permissive CORS headers, neither auth nor DB client invoked
  mockDb.reset();
  const disallowedPreflightReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "OPTIONS",
    headers: {
      "Origin": "https://attacker.example",
      "Access-Control-Request-Method": "POST",
    },
  });
  const disallowedPreflightRes = await handleAdminQuestions(disallowedPreflightReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(disallowedPreflightRes.status, 403);
  assertEquals(disallowedPreflightRes.headers.get("Access-Control-Allow-Origin"), null);
  assertEquals(disallowedPreflightRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, false);

  // 3. Actual request from disallowed origin: 403 before auth and before Supabase client
  mockDb.reset();
  const disallowedReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Origin": "https://attacker.example",
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question: "test" }),
  });
  const disallowedRes = await handleAdminQuestions(disallowedReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(disallowedRes.status, 403);
  assertEquals(disallowedRes.headers.get("Access-Control-Allow-Origin"), null);
  assertEquals(disallowedRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, false);

  // 4. Request without Origin and without valid auth: rejected by auth (401), without Supabase client
  mockDb.reset();
  const noOriginBadAuthReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "GET",
    headers: {},
  });
  const noOriginBadAuthRes = await handleAdminQuestions(noOriginBadAuthReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(noOriginBadAuthRes.status, 401);
  assertEquals(noOriginBadAuthRes.headers.get("Access-Control-Allow-Origin"), null);
  assertEquals(noOriginBadAuthRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, false);

  // 5. Request from allowed origin with invalid auth: rejected (401), retains CORS headers for browser, without DB client
  mockDb.reset();
  const authFailReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "GET",
    headers: {
      "Origin": "https://men-kada.vercel.app",
      "Authorization": "Bearer invalid_token",
    },
  });
  const authFailRes = await handleAdminQuestions(authFailReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(authFailRes.status, 401);
  assertEquals(authFailRes.headers.get("Access-Control-Allow-Origin"), "https://men-kada.vercel.app");
  assertEquals(authFailRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, false);

  // 6. Authorized admin request from allowed origin: 200, retains CORS headers, Supabase client invoked after auth
  mockDb.reset();
  const allowedReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "GET",
    headers: {
      "Origin": "https://men-kada.vercel.app",
      "Authorization": `Bearer ${validAdminToken}`,
    },
  });
  const allowedRes = await handleAdminQuestions(allowedReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(allowedRes.status, 200);
  assertEquals(allowedRes.headers.get("Access-Control-Allow-Origin"), "https://men-kada.vercel.app");
  assertEquals(allowedRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, true);
  assertEquals(mockDb.isQueryExecuted, true);
  const jsonBody = await allowedRes.json();
  assertEquals(jsonBody.success, true);
  assertEquals(jsonBody.questions.length, 1);

  // 7. Authorized admin request without Origin (direct non-browser client): 200, auth succeeds, no Allow-Origin header
  mockDb.reset();
  const directReq = new Request("https://api.test/functions/v1/admin-questions", {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
    },
  });
  const directRes = await handleAdminQuestions(directReq, {
    env: corsEnv,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb,
  });
  assertEquals(directRes.status, 200);
  assertEquals(directRes.headers.get("Access-Control-Allow-Origin"), null);
  assertEquals(directRes.headers.get("Vary"), "Origin");
  assertEquals(mockDb.isInvoked, true);

  // 8. Security order verification in production path:
  // When supabaseClient is NOT provided, DB client creation is only evaluated after auth.
  // Missing DB credentials fail closed with 500 only after auth passes, never for preflight or unauth.
  const envMissingDb = {
    ...corsEnv,
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
  };

  // Preflight succeeds (204) even if DB credentials missing (proves DB not touched)
  const preflightNoDbRes = await handleAdminQuestions(preflightReq, {
    env: envMissingDb,
    authOptions: { jwks: testJwks },
  });
  assertEquals(preflightNoDbRes.status, 204);

  // Disallowed origin blocked (403) without touching DB
  const disallowedNoDbRes = await handleAdminQuestions(disallowedReq, {
    env: envMissingDb,
    authOptions: { jwks: testJwks },
  });
  assertEquals(disallowedNoDbRes.status, 403);

  // Unauthenticated request blocked (401) without touching DB
  const unauthNoDbRes = await handleAdminQuestions(authFailReq, {
    env: envMissingDb,
    authOptions: { jwks: testJwks },
  });
  assertEquals(unauthNoDbRes.status, 401);

  // Authorized request only reaches DB initialization (returns 500 because SUPABASE_URL is missing)
  const authPassNoDbRes = await handleAdminQuestions(allowedReq, {
    env: envMissingDb,
    authOptions: { jwks: testJwks },
  });
  assertEquals(authPassNoDbRes.status, 500);
  const errJson = await authPassNoDbRes.json();
  assertEquals(errJson.success, false);
});

// =============================================================================
// JWKS Resolver Lifecycle & Caching Tests
// =============================================================================

Deno.test("JWKS Cache: Resolver is reused for repeated requests with the same issuer", () => {
  clearRemoteJwksCache();
  const issuer = "https://clerk.trusted-test.org";

  const resolverFirst = getRemoteJwksResolver(issuer);
  const resolverSecond = getRemoteJwksResolver(issuer);

  assertEquals(resolverFirst, resolverSecond, "Resolver must be strictly reused for the same configured issuer");
  clearRemoteJwksCache();
});

Deno.test("JWKS Cache: Different issuers receive distinct, isolated resolvers and never share one", () => {
  clearRemoteJwksCache();
  const issuerA = "https://clerk.tenant-alpha.com";
  const issuerB = "https://clerk.tenant-beta.com";

  const resolverA = getRemoteJwksResolver(issuerA);
  const resolverB = getRemoteJwksResolver(issuerB);

  assert(resolverA !== resolverB, "Resolvers across different issuers must remain strictly isolated");
  clearRemoteJwksCache();
});

Deno.test("JWKS Cache: Cache reset via clearRemoteJwksCache purges cached instances", () => {
  clearRemoteJwksCache();
  const issuer = "https://clerk.trusted-test.org";

  const resolverBefore = getRemoteJwksResolver(issuer);
  clearRemoteJwksCache();
  const resolverAfter = getRemoteJwksResolver(issuer);

  assert(resolverBefore !== resolverAfter, "clearRemoteJwksCache must purge existing resolver instances");
  clearRemoteJwksCache();
});

Deno.test("JWKS Cache: Injected options.jwks completely overrides remote resolver cache", async () => {
  clearRemoteJwksCache();
  const validToken = await createTestJwt();
  const req = createTestRequest(`Bearer ${validToken}`);

  // Test with injected local JWKS (no network call to remote Clerk JWKS)
  const result = await authenticateAdmin(req, {
    env: DEFAULT_TEST_ENV,
    jwks: testJwks,
  });

  assertEquals(result.authorized, true);
  assertEquals(result.userId, TEST_ADMIN_ID);
  clearRemoteJwksCache();
});

// =============================================================================
// Arabic Text Normalization Tests (normalizeArabicText)
// =============================================================================

Deno.test("Normalization: Whitespace normalization collapses repeated spaces and trims ends", () => {
  assertEquals(normalizeArabicText("   سؤال    تجريبي   مهم   "), "سؤال تجريبي مهم");
  assertEquals(normalizeArabicText("\tسؤال\n\rمتعدد\tالأسطر  "), "سؤال متعدد الاسطر");
});

Deno.test("Normalization: Strips Arabic diacritics (tashkeel / harakat)", () => {
  const withTashkeel = "مَن هُوَ نِزَارُ قَبَّانِي؟";
  const withoutTashkeel = "من هو نزار قباني";
  assertEquals(normalizeArabicText(withTashkeel), withoutTashkeel);
});

Deno.test("Normalization: Strips punctuation marks (Arabic & English question marks, commas, periods)", () => {
  const withPunctuation = "سؤال: هل دمشق, أقدم مدينة... في العالم؟! - نعم.";
  const expected = "سؤال هل دمشق اقدم مدينه في العالم نعم";
  assertEquals(normalizeArabicText(withPunctuation), expected);
});

Deno.test("Normalization: Unifies all hamza forms (إ, أ, آ, ا) to bare alif (ا)", () => {
  const withHamzas = "أين إبراهيم وآدم؟";
  const expected = "اين ابراهيم وادم";
  assertEquals(normalizeArabicText(withHamzas), expected);
});

Deno.test("Normalization: Unifies Taa Marbuta (ة) and Haa (ه)", () => {
  assertEquals(normalizeArabicText("معاوية وعمارة وفاطمة"), "معاويه وعماره وفاطمه");
  assertEquals(normalizeArabicText("مدينة قديمة"), "مدينه قديمه");
});

Deno.test("Normalization: Unifies Alif Maqsura (ى) and Yaa (ي)", () => {
  assertEquals(normalizeArabicText("على ودمشقى وموسي"), "علي ودمشقي وموسي");
});

Deno.test("Normalization: Non-string and empty inputs return empty string safely", () => {
  assertEquals(normalizeArabicText(""), "");
  assertEquals(normalizeArabicText(null), "");
  assertEquals(normalizeArabicText(undefined), "");
  assertEquals(normalizeArabicText(12345), "");
  assertEquals(normalizeArabicText({}), "");
});

// =============================================================================
// Server Duplicate Detection Tests (handleAdminQuestions POST Branch B)
// =============================================================================

function createMockSupabaseForDuplicateTests(
  existingQuestions: Array<{ id: number; question_text: string }> = [],
  options: {
    failFetch?: boolean;
    failInsert?: boolean;
    insertErrorCode?: string;
    insertErrorMessage?: string;
    failUpdate?: boolean;
    updateErrorCode?: string;
    updateErrorMessage?: string;
  } = {}
) {
  let selectCalled = false;
  let insertCalled = false;
  let updateCalled = false;
  let insertedPayload: any = null;
  let updatedPayload: any = null;
  let excludedId: number | null = null;

  return {
    from: (table: string) => {
      assertEquals(table, "questions", "Must query the questions table");
      return {
        select: (cols?: string) => {
          selectCalled = true;
          const chainable = {
            neq: (col: string, val: any) => {
              if (col === "id") excludedId = Number(val);
              return chainable;
            },
            then: (resolve: (val: any) => void) => {
              if (options.failFetch) {
                resolve({ data: null, error: { message: "Simulated DB read error" } });
              } else {
                const filtered = excludedId !== null
                  ? existingQuestions.filter((q) => q.id !== excludedId)
                  : existingQuestions;
                resolve({ data: filtered, error: null });
              }
            },
          };
          return chainable;
        },
        insert: (records: any[]) => {
          insertCalled = true;
          insertedPayload = records;
          return {
            select: () => ({
              single: () => {
                if (options.failInsert) {
                  return Promise.resolve({
                    data: null,
                    error: {
                      code: options.insertErrorCode || "PGRST500",
                      message: options.insertErrorMessage || "Simulated DB insert error",
                    },
                  });
                }
                return Promise.resolve({ data: { id: 888, ...records[0] }, error: null });
              },
              then: (resolve: (val: any) => void) => {
                // For bulk import without .single()
                if (options.failInsert) {
                  resolve({
                    data: null,
                    error: {
                      code: options.insertErrorCode || "PGRST500",
                      message: options.insertErrorMessage || "Simulated DB bulk insert error",
                    },
                  });
                } else {
                  resolve({
                    data: records.map((r, i) => ({ id: 900 + i, ...r })),
                    error: null,
                  });
                }
              },
            }),
          };
        },
        update: (record: any) => {
          updateCalled = true;
          updatedPayload = record;
          return {
            eq: (col: string, val: any) => {
              return {
                select: () => ({
                  single: () => {
                    if (options.failUpdate) {
                      return Promise.resolve({
                        data: null,
                        error: {
                          code: options.updateErrorCode || "PGRST500",
                          message: options.updateErrorMessage || "Simulated DB update error",
                        },
                      });
                    }
                    return Promise.resolve({ data: { id: val, ...record }, error: null });
                  },
                }),
              };
            },
          };
        },
      };
    },
    get selectCalled() {
      return selectCalled;
    },
    get insertCalled() {
      return insertCalled;
    },
    get updateCalled() {
      return updateCalled;
    },
    get insertedPayload() {
      return insertedPayload;
    },
    get updatedPayload() {
      return updatedPayload;
    },
  };
}

Deno.test("Duplicate Prevention: New non-duplicate question is accepted and inserted (201 Created)", async () => {
  const existingQuestions = [
    { id: 10, question_text: "ما هي عاصمة سوريا؟" },
    { id: 20, question_text: "من هو الشاعر السوري نزار قباني؟" },
  ];
  const mockDb = createMockSupabaseForDuplicateTests(existingQuestions);
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "من هو بطل مسلسل مرايا؟",
      approved_answer: "ياسر العظمة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 201);
  assertEquals(mockDb.selectCalled, true, "Must inspect existing questions before insert");
  assertEquals(mockDb.insertCalled, true, "Must call insert when question is unique");
  const json = await res.json();
  assertEquals(json.success, true);
  assertEquals(json.message, "تمت إضافة السؤال بنجاح.");
});

Deno.test("Duplicate Prevention: Exact literal duplicate returns 409 Conflict and halts insert", async () => {
  const existingQuestions = [
    { id: 42, question_text: "من هو مؤلف مسلسل مرايا؟" },
  ];
  const mockDb = createMockSupabaseForDuplicateTests(existingQuestions);
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "دراما وتلفزيون سوري",
      points: 200,
      question_text: "من هو مؤلف مسلسل مرايا؟",
      approved_answer: "ياسر العظمة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409, "Must return HTTP 409 Conflict for duplicate questions");
  assertEquals(mockDb.selectCalled, true, "Must check database before insert");
  assertEquals(mockDb.insertCalled, false, "Insert must NEVER be called on duplicate");

  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.");
  assert(!json.error.includes("42"), "Must not leak internal question ID or details");
});

Deno.test("Duplicate Prevention: Duplicate with extra spaces and question mark is caught (409 Conflict)", async () => {
  const existingQuestions = [
    { id: 42, question_text: "من هو مؤلف مسلسل مرايا" },
  ];
  const mockDb = createMockSupabaseForDuplicateTests(existingQuestions);
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "دراما وتلفزيون سوري",
      points: 400,
      question_text: "   من   هو   مؤلف   مسلسل مرايا ؟  ",
      approved_answer: "ياسر العظمة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409);
  assertEquals(mockDb.insertCalled, false, "Insert must not be called");
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.");
});

Deno.test("Duplicate Prevention: Duplicate with tashkeel and hamza variations is caught (409 Conflict)", async () => {
  const existingQuestions = [
    { id: 50, question_text: "اين يقع قصر العظم" },
  ];
  const mockDb = createMockSupabaseForDuplicateTests(existingQuestions);
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "جغرافيا ومعالم وآثار",
      points: 200,
      question_text: "أَيْنَ يَقَعُ قَصْرُ الْعَظْمِ؟",
      approved_answer: "دمشق",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409);
  assertEquals(mockDb.insertCalled, false, "Insert must not be called");
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.");
});

Deno.test("Duplicate Prevention: Database read error fails closed with 500 and halts insert", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], { failFetch: true });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي يفشل عند فحص قاعدة البيانات",
      approved_answer: "إجابة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 500);
  assertEquals(mockDb.selectCalled, true);
  assertEquals(mockDb.insertCalled, false, "Must fail closed: query failure must never allow insert");
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "تعذر التحقق من تكرار السؤال بسبب خطأ في قاعدة البيانات.");
});

Deno.test("isUniqueViolation: Distinguishes normalized_text constraint violations from unrelated unique constraints and generic errors", () => {
  // Target normalized_text constraint violations (should return true -> 409)
  assertEquals(isUniqueViolation({ code: "23505", message: 'duplicate key value violates unique constraint "uq_questions_normalized_text"' }), true);
  assertEquals(isUniqueViolation({ code: 23505, message: 'duplicate key value violates unique constraint "idx_questions_normalized_text"' }), true);
  assertEquals(isUniqueViolation({ code: "23505", details: "Key (normalized_text)=(xyz) already exists." }), true);

  // Unrelated unique constraint violations (should return false -> 500)
  assertEquals(isUniqueViolation({ code: "23505", message: 'duplicate key value violates unique constraint "questions_pkey"', details: "Key (id)=(1) already exists." }), false);
  assertEquals(isUniqueViolation({ code: "23505", message: 'duplicate key value violates unique constraint "users_email_key"' }), false);
  assertEquals(isUniqueViolation({ code: 23505, details: "Key (slug)=(my-slug) already exists." }), false);

  // Generic and non-unique errors (should return false -> 500)
  assertEquals(isUniqueViolation({ code: "42P01", message: "relation does not exist" }), false);
  assertEquals(isUniqueViolation({ code: "23502", message: "null value violates not-null" }), false);
  assertEquals(isUniqueViolation({ code: "08006", message: "connection failure" }), false);
  assertEquals(isUniqueViolation(null), false);
  assertEquals(isUniqueViolation(undefined), false);
});

Deno.test("Duplicate Prevention: Database 23505 unique constraint violation on normalized_text returns 409 Conflict", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], {
    failInsert: true,
    insertErrorCode: "23505",
    insertErrorMessage: 'duplicate key value violates unique constraint "uq_questions_normalized_text"',
  });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي يواجه سباق متزامن",
      approved_answer: "إجابة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409);
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.");
});

Deno.test("Duplicate Prevention: Unrelated database unique violation (e.g. questions_pkey) returns 500, not 409", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], {
    failInsert: true,
    insertErrorCode: "23505",
    insertErrorMessage: 'duplicate key value violates unique constraint "questions_pkey"',
  });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي يصطدم بـ pkey فريد غير متعلق بنص السؤال",
      approved_answer: "إجابة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 500);
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "فشل إدخال السؤال في قاعدة البيانات.");
});

Deno.test("Duplicate Prevention: Concurrency simulation — two simultaneous duplicate requests, winner gets 201, loser gets 409", async () => {
  let hasInserted = false;
  const mockDb = {
    from: (_table: string) => ({
      select: (_cols?: string) => ({
        // Simulated TOCTOU: Both requests query concurrently and neither sees the other in pre-check!
        then: (resolve: any) => resolve({ data: [], error: null }),
      }),
      insert: (payload: any[]) => ({
        select: () => ({
          single: async () => {
            if (!hasInserted) {
              hasInserted = true;
              return { data: { id: 101, ...payload[0] }, error: null };
            }
            // Second concurrent insert hits PostgreSQL unique constraint uq_questions_normalized_text!
            return {
              data: null,
              error: {
                code: "23505",
                message: 'duplicate key value violates unique constraint "uq_questions_normalized_text"',
                details: `Key (normalized_text)=(${payload[0].normalized_text}) already exists.`,
              },
            };
          },
        }),
      }),
    }),
  };

  const validAdminToken = await createTestJwt();
  const makeReq = () => new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي متزامن في نفس اللحظة",
      approved_answer: "إجابة",
    }),
  });

  // Execute two requests simultaneously under concurrency conditions
  const [res1, res2] = await Promise.all([
    handleAdminQuestions(makeReq(), {
      env: DEFAULT_TEST_ENV,
      authOptions: { jwks: testJwks },
      supabaseClient: mockDb as any,
    }),
    handleAdminQuestions(makeReq(), {
      env: DEFAULT_TEST_ENV,
      authOptions: { jwks: testJwks },
      supabaseClient: mockDb as any,
    }),
  ]);

  const statuses = [res1.status, res2.status].sort();
  assertEquals(statuses, [201, 409], "One simultaneous request must succeed (201) and the duplicate must be rejected (409)");
  const json409 = await (res1.status === 409 ? res1.json() : res2.json());
  assertEquals(json409.success, false);
  assertEquals(json409.error, "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.");
});

Deno.test("Duplicate Prevention: Non-duplicate database insert error returns 500, not 409", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], {
    failInsert: true,
    insertErrorCode: "08006",
    insertErrorMessage: "Connection failure to database",
  });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي",
      approved_answer: "إجابة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 500);
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "فشل إدخال السؤال في قاعدة البيانات.");
});

Deno.test("Bulk Import: Rejects entire batch when intra-batch duplicate exists with 400 Bad Request", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([]);
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions?action=import", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      questions: [
        {
          category: "مشاهير وشخصيات سورية",
          points: 200,
          question_text: "ما هي عاصمة سوريا؟",
          approved_answer: "دمشق",
        },
        {
          category: "مشاهير وشخصيات سورية",
          points: 400,
          question_text: "من هو نزار قباني؟",
          approved_answer: "شاعر سوري",
        },
        {
          category: "دراما وتلفزيون سوري",
          points: 200,
          question_text: "مَا هِيَ عَاصِمَةُ سُورِيَا", // normalized duplicate of row 1!
          approved_answer: "مدينة دمشق",
        },
      ],
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 400);
  assertEquals(mockDb.insertCalled, false, "Must strictly halt before database insertion");
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error.includes("مكرر داخل الدفعة نفسها"), true);
  assertEquals(json.details.length, 1);
  assertEquals(json.details[0].rowNumber, 3);
});

Deno.test("Bulk Import: Valid unique batch succeeds with 201 and populates normalized_text", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([]);
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions?action=import", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      questions: [
        {
          category: "مشاهير وشخصيات سورية",
          points: 200,
          question_text: "ما هي عاصمة سوريا؟",
          approved_answer: "دمشق",
        },
        {
          category: "مشاهير وشخصيات سورية",
          points: 400,
          question_text: "من هو نزار قباني؟",
          approved_answer: "شاعر سوري",
        },
      ],
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 201);
  assertEquals(mockDb.insertCalled, true);
  assertEquals(mockDb.insertedPayload.length, 2);
  assertEquals(mockDb.insertedPayload[0].normalized_text, "ما هي عاصمه سوريا");
  assertEquals(mockDb.insertedPayload[1].normalized_text, "من هو نزار قباني");
  const json = await res.json();
  assertEquals(json.success, true);
  assertEquals(json.importedCount, 2);
});

Deno.test("Bulk Import: Database 23505 unique violation returns 409 Conflict for entire batch", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], {
    failInsert: true,
    insertErrorCode: "23505",
    insertErrorMessage: 'duplicate key value violates unique constraint "idx_questions_normalized_text"',
  });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions?action=import", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      questions: [
        {
          category: "مشاهير وشخصيات سورية",
          points: 200,
          question_text: "سؤال جديد 1",
          approved_answer: "إجابة 1",
        },
        {
          category: "مشاهير وشخصيات سورية",
          points: 400,
          question_text: "سؤال موجود مسبقاً في قاعدة البيانات",
          approved_answer: "إجابة 2",
        },
      ],
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409);
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error.includes("يوجد سؤال واحد أو أكثر مكرر وموجود مسبقاً"), true);
});

Deno.test("Update Question: Rejects changing question text to match existing question with 409", async () => {
  const existingQuestions = [
    { id: 10, question_text: "ما هي عاصمة سوريا؟" },
    { id: 20, question_text: "من هو نزار قباني؟" },
  ];
  const mockDb = createMockSupabaseForDuplicateTests(existingQuestions);
  const validAdminToken = await createTestJwt();

  // Attempting to update question ID 10 to have the text of question ID 20
  const req = new Request("https://api.test/functions/v1/admin-questions?id=10", {
    method: "PUT",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "مَنْ هُوَ نِزَارُ قَبَّانِي؟", // Matches ID 20 after normalization
      approved_answer: "شاعر سوري",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409);
  assertEquals(mockDb.updateCalled, false, "Must not execute update when duplicate detected");
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "لا يمكن تعديل السؤال لأن النص الجديد مكرر وموجود مسبقاً في بنك الأسئلة.");
});

Deno.test("Update Question: Updating other fields without changing text succeeds without self-conflict", async () => {
  const existingQuestions = [
    { id: 10, question_text: "ما هي عاصمة سوريا؟" },
    { id: 20, question_text: "من هو نزار قباني؟" },
  ];
  const mockDb = createMockSupabaseForDuplicateTests(existingQuestions);
  const validAdminToken = await createTestJwt();

  // Updating question ID 10 with new points and answer, keeping the same question text
  const req = new Request("https://api.test/functions/v1/admin-questions?id=10", {
    method: "PUT",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 400, // Changed points from 200 to 400
      question_text: "ما هي عاصمة سوريا؟", // Same text
      approved_answer: "مدينة دمشق الفيحاء", // Updated answer
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 200);
  assertEquals(mockDb.updateCalled, true);
  assertEquals(mockDb.updatedPayload.points, 400);
  assertEquals(mockDb.updatedPayload.normalized_text, "ما هي عاصمه سوريا");
  const json = await res.json();
  assertEquals(json.success, true);
});

Deno.test("Update Question: Database 23505 unique violation returns 409 Conflict", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], {
    failUpdate: true,
    updateErrorCode: "23505",
    updateErrorMessage: 'duplicate key value violates unique constraint "idx_questions_normalized_text"',
  });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions?id=10", {
    method: "PUT",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي لتحديث يصطدم بتعارض فريد",
      approved_answer: "إجابة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 409);
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "لا يمكن تعديل السؤال لأن النص الجديد مكرر وموجود مسبقاً في بنك الأسئلة.");
});

Deno.test("Update Question: Non-duplicate database update error returns 500, not 409", async () => {
  const mockDb = createMockSupabaseForDuplicateTests([], {
    failUpdate: true,
    updateErrorCode: "42P01",
    updateErrorMessage: "relation questions does not exist",
  });
  const validAdminToken = await createTestJwt();

  const req = new Request("https://api.test/functions/v1/admin-questions?id=10", {
    method: "PUT",
    headers: {
      "Authorization": `Bearer ${validAdminToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      category: "مشاهير وشخصيات سورية",
      points: 200,
      question_text: "سؤال تجريبي لتحديث يواجه خطأ قاعدة بيانات عام",
      approved_answer: "إجابة",
    }),
  });

  const res = await handleAdminQuestions(req, {
    env: DEFAULT_TEST_ENV,
    authOptions: { jwks: testJwks },
    supabaseClient: mockDb as any,
  });

  assertEquals(res.status, 500);
  const json = await res.json();
  assertEquals(json.success, false);
  assertEquals(json.error, "فشل تحديث السؤال في قاعدة البيانات.");
});




