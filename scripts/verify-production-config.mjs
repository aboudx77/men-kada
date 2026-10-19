#!/usr/bin/env node

/**
 * verify-production-config.mjs
 * 
 * Production Configuration and Secrets Validator for Men Kada.
 * 
 * Verifies that all required frontend and Supabase Edge Function environment
 * variables meet canonical production security constraints without EVER logging,
 * exposing, or leaking secret values.
 * 
 * Usage:
 *   node scripts/verify-production-config.mjs
 *   node scripts/verify-production-config.mjs --env-file /path/to/.env
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Read environment from process.env or local .env files safely
function loadEnvSafe() {
  const merged = { ...process.env };

  const envPaths = [
    path.join(rootDir, '.env'),
    path.join(rootDir, 'frontend', '.env')
  ];

  for (const p of envPaths) {
    if (fs.existsSync(p)) {
      try {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx > 0) {
            const key = trimmed.slice(0, eqIdx).trim();
            const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
            if (!merged[key]) {
              merged[key] = val;
            }
          }
        }
      } catch {
        // Safe fallback
      }
    }
  }

  return merged;
}

const env = loadEnvSafe();

// Canonical validators that never return or expose secret values
const CHECKS = [
  {
    category: 'Edge Function (auth.ts)',
    key: 'CLERK_ISSUER',
    description: 'Trusted Clerk Authentication Issuer (HTTPS URL without trailing slash)',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing variable.' };
      if (typeof val !== 'string') return { pass: false, note: 'Must be string.' };
      if (!val.startsWith('https://')) return { pass: false, note: 'Must start with https://' };
      if (val.endsWith('/')) return { pass: false, note: 'Must not contain trailing slash.' };
      if (val.includes('your-clerk-domain')) return { pass: false, note: 'Contains template placeholder.' };
      try {
        const u = new URL(val);
        if (u.protocol !== 'https:') return { pass: false, note: 'Protocol must be https:' };
        if (u.pathname !== '' && u.pathname !== '/') return { pass: false, note: 'Must not contain path.' };
        return { pass: true, note: 'Valid HTTPS issuer URL structure.' };
      } catch {
        return { pass: false, note: 'Invalid URL format.' };
      }
    }
  },
  {
    category: 'Edge Function (auth.ts)',
    key: 'CLERK_AUTHORIZED_PARTIES',
    description: 'Approved frontend origins for Clerk token `azp` claim',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing variable.' };
      const entries = val.split(',').map(s => s.trim()).filter(Boolean);
      if (entries.length === 0) return { pass: false, note: 'Empty origin list.' };
      for (const entry of entries) {
        if (entry.includes('*')) return { pass: false, note: 'Wildcards (*) are strictly forbidden.' };
        if (entry.endsWith('/')) return { pass: false, note: 'Must not end with a trailing slash.' };
        try {
          const u = new URL(entry);
          if (u.pathname !== '' && u.pathname !== '/') return { pass: false, note: 'Origins must not include paths.' };
          if (u.search || u.hash) return { pass: false, note: 'Must not contain query or fragment.' };
        } catch {
          return { pass: false, note: 'Malformed URL in origins list.' };
        }
      }
      const hasProdOrigin = entries.includes('https://men-kada.vercel.app');
      return {
        pass: true,
        note: hasProdOrigin
          ? `Valid origin format (${entries.length} origin(s), includes production Vercel).`
          : `Valid origin format (${entries.length} origin(s)).`
      };
    }
  },
  {
    category: 'Edge Function (auth.ts)',
    key: 'ADMIN_USER_IDS',
    description: 'Server-side allowlist of administrator Clerk User IDs (`sub` claim)',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing variable (admin operations will fail with 503).' };
      const ids = val.split(',').map(s => s.trim()).filter(Boolean);
      if (ids.length === 0) return { pass: false, note: 'Empty admin IDs list.' };
      if (ids.some(id => id.includes('user_admin_id_here') || id === 'placeholder')) {
        return { pass: false, note: 'Contains placeholder admin ID.' };
      }
      return { pass: true, note: `Configured with ${ids.length} admin ID(s).` };
    }
  },
  {
    category: 'Edge Function (cors.ts)',
    key: 'CORS_ALLOWED_ORIGINS',
    description: 'Approved origins for browser CORS access',
    validate: (val, allEnv) => {
      if (!val) return { pass: false, note: 'Missing variable (CORS will fail-closed).' };
      const entries = val.split(',').map(s => s.trim()).filter(Boolean);
      if (entries.length === 0) return { pass: false, note: 'Empty origins list.' };
      const isProd = (allEnv.ENVIRONMENT || '').toLowerCase().trim() === 'production';
      for (const entry of entries) {
        if (entry.includes('*')) return { pass: false, note: 'Wildcards forbidden.' };
        if (entry.endsWith('/')) return { pass: false, note: 'Trailing slashes forbidden.' };
        if (isProd && (entry.includes('localhost') || entry.includes('127.0.0.1'))) {
          return { pass: false, note: 'localhost is forbidden in production environment.' };
        }
        try {
          const u = new URL(entry);
          if (u.pathname !== '' && u.pathname !== '/') return { pass: false, note: 'Must not contain path.' };
        } catch {
          return { pass: false, note: 'Malformed URL origin.' };
        }
      }
      return { pass: true, note: `Valid CORS allowlist (${entries.length} origin(s)).` };
    }
  },
  {
    category: 'Edge Function (cors.ts)',
    key: 'ENVIRONMENT',
    description: 'Environment identifier (production for live deployment)',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing variable (treated as fail-closed, disallowing localhost).' };
      const norm = val.toLowerCase().trim();
      if (norm === 'production') return { pass: true, note: 'Set to production (strict localhost rejection active).' };
      return { pass: true, note: `Set to mode "${norm}".` };
    }
  },
  {
    category: 'Frontend (.env)',
    key: 'VITE_SUPABASE_URL',
    description: 'Supabase Project Public API URL',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing VITE_SUPABASE_URL.' };
      if (!val.startsWith('https://')) return { pass: false, note: 'Must start with https://' };
      if (val.includes('placeholder')) return { pass: false, note: 'Contains placeholder.' };
      try {
        new URL(val);
        return { pass: true, note: 'Valid HTTPS Supabase project URL.' };
      } catch {
        return { pass: false, note: 'Malformed URL format.' };
      }
    }
  },
  {
    category: 'Frontend (.env)',
    key: 'VITE_SUPABASE_ANON_KEY',
    description: 'Supabase Anonymous Public API Key',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing VITE_SUPABASE_ANON_KEY.' };
      if (val.includes('placeholder')) return { pass: false, note: 'Contains placeholder key.' };
      if (val.length < 20) return { pass: false, note: 'Key is suspiciously short.' };
      return { pass: true, note: 'Configured with valid key length.' };
    }
  },
  {
    category: 'Frontend (.env)',
    key: 'VITE_CLERK_PUBLISHABLE_KEY',
    description: 'Clerk Publishable Key for Client-Side React authentication',
    validate: (val) => {
      if (!val) return { pass: false, note: 'Missing VITE_CLERK_PUBLISHABLE_KEY.' };
      if (!val.startsWith('pk_')) return { pass: false, note: 'Must start with pk_ (pk_live_... for production).' };
      if (val.startsWith('pk_live_')) return { pass: true, note: 'Production live publishable key configured.' };
      if (val.startsWith('pk_test_')) return { pass: true, note: 'Test/dev publishable key (switch to pk_live_ for public release).' };
      return { pass: true, note: 'Configured.' };
    }
  }
];

console.log('='.repeat(80));
console.log(' MEN KADA — Production Configuration & Secrets Presence Audit');
console.log(' (Evaluates security rules without revealing or printing secret values)');
console.log('='.repeat(80));

let passCount = 0;
let failCount = 0;

for (const check of CHECKS) {
  const rawVal = env[check.key];
  const result = check.validate(rawVal, env);
  const status = result.pass ? '[PASS]' : '[MISSING/FAIL]';

  if (result.pass) passCount++;
  else failCount++;

  console.log(`\nVariable    : ${check.key}`);
  console.log(`Scope       : ${check.category}`);
  console.log(`Description : ${check.description}`);
  console.log(`Status      : ${status}`);
  console.log(`Diagnostic  : ${result.note}`);
}

console.log('\n' + '='.repeat(80));
console.log(`Audit Summary: ${passCount} Checks Passed, ${failCount} Checks Missing / Action Required`);
console.log('='.repeat(80));

if (failCount > 0) {
  console.log('\nAction Required Before Public Production Release:');
  console.log('1. For Supabase Edge Functions: Set missing secrets in Supabase Project Dashboard');
  console.log('   or via CLI: supabase secrets set KEY=VALUE');
  console.log('2. For Frontend Vercel: Set VITE_ variables in Vercel Project Environment Variables.');
} else {
  console.log('\nAll checked variables conform to production security constraints.');
}
