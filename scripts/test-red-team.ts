import { PGlite } from 'npm:@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import * as jose from 'npm:jose';
import { sanitizeSecureMediaUrl } from '../frontend/src/utils/security.js';
import { sanitizeCSVCellForExport } from '../frontend/src/features/admin/csvParser.js';
import {
  parseCorsAllowedOrigins,
  isOriginAllowed,
  buildCorsHeaders,
  isExplicitDevEnvironment,
} from '../supabase/functions/admin-questions/cors.ts';
import { authenticateAdmin } from '../supabase/functions/admin-questions/auth.ts';

// ANSI color helpers
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`${GREEN}✔ NEUTRALIZED:${RESET} ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`${RED}✖ EXPLOIT SUCCEEDED (VULNERABILITY):${RESET} ${name}\n  ${RED}Error: ${err.message}${RESET}`);
    failedCount++;
  }
}

console.log(`${BOLD}${CYAN}================================================================================${RESET}`);
console.log(`${BOLD}${CYAN} MEN KADA — Adversary Red-Team Simulation & Attack Resistance Suite${RESET}`);
console.log(`${CYAN} Simulating real-world malicious actor attack vectors against the hardened system${RESET}`);
console.log(`${BOLD}${CYAN}================================================================================${RESET}\n`);

// -----------------------------------------------------------------------------
// SECTION 1: ATTACK VECTOR - CORS & ORIGIN SPOOFING
// -----------------------------------------------------------------------------
await test('Adversary Attack 1.1: Suffix Spoofing on Allowed Origin (e.g. men-kada.vercel.app.attacker.com)', async () => {
  const allowed = 'https://men-kada.vercel.app';
  const maliciousOrigin = 'https://men-kada.vercel.app.attacker.com';
  const parsed = parseCorsAllowedOrigins(allowed, {
    disallowLocalhost: !isExplicitDevEnvironment('production'),
  });
  const isAllowed = isOriginAllowed(maliciousOrigin, parsed.origins);
  const headers = buildCorsHeaders(maliciousOrigin, isAllowed);
  assert(
    !headers['Access-Control-Allow-Origin'],
    `CORS must NOT reflect malicious suffix-spoofed origin! Got: ${headers['Access-Control-Allow-Origin']}`
  );
});

await test('Adversary Attack 1.2: Subdomain Hijack Attempt (e.g. evil-men-kada.vercel.app)', async () => {
  const allowed = 'https://men-kada.vercel.app';
  const maliciousOrigin = 'https://evil-men-kada.vercel.app';
  const parsed = parseCorsAllowedOrigins(allowed, {
    disallowLocalhost: !isExplicitDevEnvironment('production'),
  });
  const isAllowed = isOriginAllowed(maliciousOrigin, parsed.origins);
  const headers = buildCorsHeaders(maliciousOrigin, isAllowed);
  assert(
    !headers['Access-Control-Allow-Origin'],
    `CORS must NOT reflect malicious subdomain! Got: ${headers['Access-Control-Allow-Origin']}`
  );
});

await test('Adversary Attack 1.3: Localhost Origin Attempt against Production Deployment', async () => {
  const allowed = 'https://men-kada.vercel.app,http://localhost:5173';
  const localDevOrigin = 'http://localhost:5173';
  const parsed = parseCorsAllowedOrigins(allowed, {
    disallowLocalhost: !isExplicitDevEnvironment('production'),
  });
  const isAllowed = isOriginAllowed(localDevOrigin, parsed.origins);
  const headers = buildCorsHeaders(localDevOrigin, isAllowed);
  assert(
    !headers['Access-Control-Allow-Origin'],
    `CORS in production must reject localhost origins! Got: ${headers['Access-Control-Allow-Origin']}`
  );
});

// -----------------------------------------------------------------------------
// SECTION 2: ATTACK VECTOR - XSS & PROTOCOL HIJACKING
// -----------------------------------------------------------------------------
await test('Adversary Attack 2.1: JavaScript Pseudo-Protocol Injection in Question Media URL', async () => {
  const attackPayloads = [
    'javascript:alert(document.cookie)',
    'JAVASCRIPT:alert(1)',
    '  javascript:/*--></title></style></textarea></script>*/<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'vbscript:msgbox("hacked")',
    'file:///etc/passwd',
  ];
  for (const payload of attackPayloads) {
    const sanitized = sanitizeSecureMediaUrl(payload);
    assert(sanitized === null, `Attack payload "${payload}" was not neutralized! Got: ${sanitized}`);
  }
});

await test('Adversary Attack 2.2: Directory Traversal via Root-Relative Path in Media URL', async () => {
  const traversalPayloads = [
    '/images/../../etc/passwd',
    '/assets/..\\..\\windows\\system32',
    '//attacker.com/evil.jpg',
  ];
  for (const payload of traversalPayloads) {
    const sanitized = sanitizeSecureMediaUrl(payload);
    assert(sanitized === null, `Directory traversal "${payload}" was not blocked! Got: ${sanitized}`);
  }
});

// -----------------------------------------------------------------------------
// SECTION 3: ATTACK VECTOR - CSV FORMULA INJECTION (DDE)
// -----------------------------------------------------------------------------
await test('Adversary Attack 3.1: Weaponized Spreadsheet Formula in Question Export', async () => {
  const ddePayloads = [
    '=cmd|\'/C calc\'!\'A0\'',
    '+1+1;cmd|\'/C notepad\'!\'A0\'',
    '-2+3*cmd|\'/C powershell\'!\'A0\'',
    '@SUM(1+1)*cmd|\'/C calc\'!\'A0\'',
    '\t=1+1',
    '\r=1+1',
  ];
  for (const payload of ddePayloads) {
    const sanitized = sanitizeCSVCellForExport(payload);
    assert(
      sanitized.startsWith("'"),
      `DDE payload "${payload}" was not disarmed with leading single quote! Got: ${sanitized}`
    );
  }
});

// -----------------------------------------------------------------------------
// SECTION 4: ATTACK VECTOR - POSTGRESQL ENGINE ADVERSARY EXPLOITS
// -----------------------------------------------------------------------------
const db = new PGlite();
await db.exec(`
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      CREATE ROLE service_role NOLOGIN;
    END IF;
  END $$;

  CREATE TABLE IF NOT EXISTS game_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      round_id INTEGER DEFAULT 1,
      team_a_name TEXT NOT NULL,
      team_b_name TEXT NOT NULL,
      team_a_score INTEGER DEFAULT 0,
      team_b_score INTEGER DEFAULT 0,
      team_a_cards JSONB DEFAULT '["double", "shield", "steal"]'::jsonb,
      team_b_cards JSONB DEFAULT '["double", "trap", "expert"]'::jsonb,
      current_turn TEXT DEFAULT 'Team A',
      used_questions INTEGER[] DEFAULT ARRAY[]::INTEGER[],
      used_tiles TEXT[] DEFAULT ARRAY[]::TEXT[],
      status TEXT DEFAULT 'active',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
  );

  CREATE TABLE IF NOT EXISTS questions (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL,
      points INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      approved_answer TEXT NOT NULL,
      hint TEXT,
      ai_hint TEXT,
      media_type TEXT DEFAULT 'none',
      media_url TEXT DEFAULT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
  );
`);

// Apply all 3 migrations
const migrations = [
  '20261019_secure_game_sessions_backend.sql',
  '20261023_secure_match_questions_rpc.sql',
  '20261024_secure_session_input_bounds.sql',
];
for (const migration of migrations) {
  const sql = fs.readFileSync(path.resolve('supabase', 'migrations', migration), 'utf8');
  await db.exec(sql);
}

// Seed mock questions
await db.exec(`
  INSERT INTO questions (id, category, points, question_text, approved_answer, hint, ai_hint)
  VALUES 
    (1, 'مشاهير وشخصيات سورية', 200, 'سؤال تجريبي مشاهير 200', 'جواب', 'تلميح', 'تلميح ذكي'),
    (2, 'مشاهير وشخصيات سورية', 400, 'سؤال تجريبي مشاهير 400', 'جواب', 'تلميح', 'تلميح ذكي'),
    (3, 'مشاهير وشخصيات سورية', 800, 'سؤال تجريبي مشاهير 800', 'جواب', 'تلميح', 'تلميح ذكي');
`);

await test('Adversary Attack 4.1: Bulk Scraping Questions Table directly with anon key', async () => {
  let scraped = false;
  try {
    await db.exec(`
      SET ROLE anon;
      SELECT * FROM questions;
      RESET ROLE;
    `);
    scraped = true;
  } catch (err: any) {
    assert(err.message.includes('permission denied'), `Unexpected error: ${err.message}`);
  } finally {
    try { await db.exec('RESET ROLE;'); } catch {}
  }
  assert(!scraped, 'Anon role was able to directly query SELECT * FROM questions! (Bulk scraping vulnerability)');
});

await test('Adversary Attack 4.2: Direct Snooping on game_session_secrets table', async () => {
  let snooped = false;
  try {
    await db.exec(`
      SET ROLE anon;
      SELECT * FROM game_session_secrets;
      RESET ROLE;
    `);
    snooped = true;
  } catch (err: any) {
    assert(err.message.includes('permission denied'), `Unexpected error: ${err.message}`);
  } finally {
    try { await db.exec('RESET ROLE;'); } catch {}
  }
  assert(!snooped, 'Anon role was able to query game_session_secrets!');
});

await test('Adversary Attack 4.3: SQL Injection via Team Names during Session Creation', async () => {
  const sqlInjectionName = "Team'; DROP TABLE questions; --";
  const res = await db.query(`
    SELECT create_secure_game_session($1, 'فريق بردى') as res;
  `, [sqlInjectionName]);
  assert(res.rows.length === 1, 'Session creation failed');
  
  // Verify questions table is completely intact
  const tableCheck = await db.query("SELECT COUNT(*) as cnt FROM questions;");
  assert(Number(tableCheck.rows[0].cnt) >= 3, 'Questions table was damaged by SQL injection!');
});

await test('Adversary Attack 4.4: Unauthorized Host State Hijack (SYNC_STATE by Spectator/Non-Host)', async () => {
  const created = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const sessionId = created.session.id;

  let hijacked = false;
  try {
    await db.query(`
      SELECT submit_game_action(
        $1,
        'fake_spectator_token_1234567890',
        'SYNC_STATE',
        '{"scores": {"A": 9999, "B": 0}}'::jsonb
      );
    `, [sessionId]);
    hijacked = true;
  } catch (err: any) {
    assert(err.message.includes('Unauthorized'), `Unexpected error message: ${err.message}`);
  }
  assert(!hijacked, 'Spectator was able to execute SYNC_STATE and hijack match score!');
});

await test('Adversary Attack 4.5: Question Score Inflation (Tampering points value to 999,999)', async () => {
  const created = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const sessionId = created.session.id;
  const teamAToken = created.team_a_token;

  let inflated = false;
  try {
    await db.query(`
      SELECT submit_game_action(
        $1,
        $2,
        'ANSWER_QUESTION',
        '{"tile_id": "tile-1", "points": 999999, "award_points": 999999, "winner_team": "Team A"}'::jsonb
      );
    `, [sessionId, teamAToken]);
    inflated = true;
  } catch (err: any) {
    assert(err.message.includes('bounds'), `Unexpected error message: ${err.message}`);
  }
  assert(!inflated, 'Attacker was able to award 999,999 points!');
});

// -----------------------------------------------------------------------------
// SECTION 5: ATTACK VECTOR - CLERK JWT FORGERY & AZP HIJACKING
// -----------------------------------------------------------------------------
const { publicKey, privateKey } = await jose.generateKeyPair('RS256');
const exportedPublicJwk = await jose.exportJWK(publicKey);
exportedPublicJwk.kid = 'red-team-test-key-id';
exportedPublicJwk.use = 'sig';
exportedPublicJwk.alg = 'RS256';

const mockJwksResolver = jose.createLocalJWKSet({
  keys: [exportedPublicJwk],
});

const DEFAULT_REDTEAM_ENV = {
  CLERK_ISSUER: 'https://clerk.trusted-domain.com',
  ADMIN_USER_IDS: 'user_admin_1',
  CLERK_AUTHORIZED_PARTIES: 'https://men-kada.vercel.app',
};

await test('Adversary Attack 5.1: Untrusted Token Issuer Claim (SSRF / Issuer Spoofing)', async () => {
  const forgedToken = await new jose.SignJWT({ sub: 'user_admin_1', azp: 'https://men-kada.vercel.app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'red-team-test-key-id' })
    .setIssuer('https://attacker-clerk-instance.com')
    .setExpirationTime('1h')
    .sign(privateKey);

  const req = new Request('https://functions.supabase.co/admin-questions', {
    headers: {
      Authorization: `Bearer ${forgedToken}`,
      Origin: 'https://men-kada.vercel.app',
    },
  });

  const authResult = await authenticateAdmin(req, {
    env: DEFAULT_REDTEAM_ENV,
    jwks: mockJwksResolver,
  });

  assert(!authResult.authorized, 'Token with untrusted issuer was accepted!');
  assert(authResult.status === 401, `Expected 401 status, got: ${authResult.status}`);
});

await test('Adversary Attack 5.2: Forged azp Origin in Admin Token', async () => {
  const forgedToken = await new jose.SignJWT({ sub: 'user_admin_1', azp: 'https://attacker.com' })
    .setProtectedHeader({ alg: 'RS256', kid: 'red-team-test-key-id' })
    .setIssuer('https://clerk.trusted-domain.com')
    .setExpirationTime('1h')
    .sign(privateKey);

  const req = new Request('https://functions.supabase.co/admin-questions', {
    headers: {
      Authorization: `Bearer ${forgedToken}`,
      Origin: 'https://attacker.com',
    },
  });

  const authResult = await authenticateAdmin(req, {
    env: DEFAULT_REDTEAM_ENV,
    jwks: mockJwksResolver,
  });

  assert(!authResult.authorized, 'Token with unauthorized azp was accepted!');
  assert(authResult.status === 403, `Expected 403 status, got: ${authResult.status}`);
});

await test('Adversary Attack 5.3: Legitimate Clerk User attempting Admin Escalation', async () => {
  const nonAdminToken = await new jose.SignJWT({ sub: 'user_regular_player_99', azp: 'https://men-kada.vercel.app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'red-team-test-key-id' })
    .setIssuer('https://clerk.trusted-domain.com')
    .setExpirationTime('1h')
    .sign(privateKey);

  const req = new Request('https://functions.supabase.co/admin-questions', {
    headers: {
      Authorization: `Bearer ${nonAdminToken}`,
      Origin: 'https://men-kada.vercel.app',
    },
  });

  const authResult = await authenticateAdmin(req, {
    env: DEFAULT_REDTEAM_ENV,
    jwks: mockJwksResolver,
  });

  assert(!authResult.authorized, 'Non-admin user was granted admin privileges!');
  assert(authResult.status === 403, `Expected 403 status, got: ${authResult.status}`);
});

// -----------------------------------------------------------------------------
// SECTION 6: ATTACK VECTOR - INFRASTRUCTURE & CSP POLICY AUDIT
// -----------------------------------------------------------------------------
await test('Adversary Attack 6.1: Vercel Security Headers & CSP Comprehensive Audit', async () => {
  const vercelJsonPath = path.resolve('vercel.json');
  assert(fs.existsSync(vercelJsonPath), 'vercel.json must exist in root');
  const vercelConfig = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));

  const headerList = vercelConfig.headers?.[0]?.headers || [];
  const headerMap = Object.fromEntries(headerList.map((h: any) => [h.key, h.value]));

  // 1. CSP Check
  const csp = headerMap['Content-Security-Policy'];
  assert(Boolean(csp), 'Content-Security-Policy header is missing');
  assert(csp.includes("frame-ancestors 'none'"), 'CSP missing frame-ancestors none (Clickjacking danger)');
  assert(csp.includes("object-src 'none'"), 'CSP missing object-src none');
  assert(csp.includes("base-uri 'self'"), 'CSP missing base-uri self');
  assert(csp.includes("https://challenges.cloudflare.com"), 'CSP missing Cloudflare Turnstile for Clerk');
  assert(csp.includes("wss://*.supabase.co"), 'CSP missing Supabase Realtime wss:');
  assert(csp.includes("https://fonts.googleapis.com"), 'CSP missing Google Fonts style-src');

  // 2. Strict Transport Security
  assert(headerMap['Strict-Transport-Security']?.includes('max-age=63072000'), 'HSTS duration insufficient');
  assert(headerMap['X-Content-Type-Options'] === 'nosniff', 'X-Content-Type-Options must be nosniff');
  assert(headerMap['X-Frame-Options'] === 'DENY', 'X-Frame-Options must be DENY');

  // 3. Output directory & rewrites
  assert(vercelConfig.outputDirectory === 'frontend/dist', 'outputDirectory must point to frontend/dist');
  assert(Array.isArray(vercelConfig.rewrites) && vercelConfig.rewrites.length > 0, 'Rewrites must exist for SPA');
});

// -----------------------------------------------------------------------------
// SUMMARY
// -----------------------------------------------------------------------------
console.log(`\n${BOLD}${CYAN}================================================================================${RESET}`);
console.log(`${BOLD}Red-Team Adversary Verification Summary:${RESET}`);
console.log(`${GREEN}Neutralized Attacks : ${passedCount}${RESET}`);
console.log(`${failedCount > 0 ? RED : GREEN}Successful Exploits : ${failedCount}${RESET}`);
console.log(`${BOLD}${CYAN}================================================================================${RESET}\n`);

if (failedCount > 0) {
  Deno.exit(1);
}
