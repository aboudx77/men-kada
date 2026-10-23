import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRawCSV,
  validateCSVRows
} from '../features/admin/csvParser.js';
import {
  parseCorsAllowedOrigins,
  isOriginAllowed,
  buildCorsHeaders,
  ALLOWED_CORS_METHODS,
  ALLOWED_CORS_HEADERS,
  CORS_MAX_AGE,
  isExplicitDevEnvironment
} from '../../../supabase/functions/admin-questions/cors.ts';
import {
  normalizeArabicText,
  isUniqueViolation,
  levenshteinDistance,
  wordJaccardSimilarity,
  areAnswersEquivalent,
  extractQuestionCore,
  isNearDuplicateQuestion,
  detectDuplicateOrNearDuplicate
} from '../../../supabase/functions/admin-questions/dedup.ts';

// =============================================================================
// Helper: Canonicalize issuer URL (mirrors Edge Function normalizeIssuer)
// =============================================================================
function normalizeIssuer(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// =============================================================================
// Helper: Parse and validate CLERK_AUTHORIZED_PARTIES (mirrors auth.ts)
// =============================================================================
function parseAuthorizedParties(rawConfig) {
  if (!rawConfig || typeof rawConfig !== 'string' || !rawConfig.trim()) {
    return { valid: false, parties: [], error: 'CLERK_AUTHORIZED_PARTIES configuration is missing or empty.' };
  }

  const rawEntries = rawConfig.split(',');
  const parties = [];

  for (const rawEntry of rawEntries) {
    const trimmed = rawEntry.trim();
    if (!trimmed) {
      return { valid: false, parties: [], error: 'CLERK_AUTHORIZED_PARTIES contains an empty origin entry.' };
    }

    try {
      const url = new URL(trimmed);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return {
          valid: false,
          parties: [],
          error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" must use http or https protocol.`,
        };
      }
      if (url.pathname !== '' && url.pathname !== '/') {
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
      if (trimmed.includes('*')) {
        return {
          valid: false,
          parties: [],
          error: `CLERK_AUTHORIZED_PARTIES entry "${trimmed}" contains wildcard which is not permitted.`,
        };
      }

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
    return { valid: false, parties: [], error: 'CLERK_AUTHORIZED_PARTIES contains no valid origins.' };
  }

  return { valid: true, parties };
}

// =============================================================================
// Helper: Validate azp claim against allowed parties (mirrors auth.ts)
// =============================================================================
function validateAuthorizedParty(azpClaim, allowedParties) {
  if (!azpClaim) {
    return { authorized: false, error: 'Access denied: Token missing authorized party (azp) claim.' };
  }
  if (typeof azpClaim !== 'string') {
    return { authorized: false, error: 'Access denied: Malformed authorized party (azp) claim.' };
  }

  const trimmedAzp = azpClaim.trim();
  let canonicalAzp = trimmedAzp;
  try {
    const url = new URL(trimmedAzp);
    canonicalAzp = url.origin;
  } catch {
    canonicalAzp = trimmedAzp;
  }

  if (!allowedParties.includes(canonicalAzp) && !allowedParties.includes(trimmedAzp)) {
    return { authorized: false, error: 'Access denied: Unauthorized party origin.' };
  }

  return { authorized: true };
}

// =============================================================================
// Helper: Server-side validateQuestionInput (mirrors Edge Function validation)
// =============================================================================
const VALID_SERVER_CATEGORIES = Object.freeze([
  "مشاهير وشخصيات سورية",
  "أمثال ومصطلحات محكية",
  "دراما وتلفزيون سوري",
  "جغرافيا ومعالم وآثار",
  "مطبخ ونَفَس أكل",
  "سبيستون وجيل الطيبين",
  "كأس سوريا ورياضة زمان",
  "قدود وموشحات حلبية",
  "حارات دمشق وعمارة زمان",
  "سينما ومسرح سوري",
  "عادات وتقاليد وضيافة",
  "بادية وسهل وجبل",
  "الثورة السورية",
]);

function isValidHttpUrl(str) {
  try {
    const url = new URL(str);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function serverValidateQuestion(input) {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Invalid request payload. Must be a JSON object.' };
  }
  const category = typeof input.category === 'string' ? input.category.trim() : '';
  const points = Number(input.points);
  const question_text = typeof input.question_text === 'string'
    ? input.question_text.trim()
    : (typeof input.question === 'string' ? input.question.trim() : '');
  const approved_answer = typeof input.approved_answer === 'string'
    ? input.approved_answer.trim()
    : (typeof input.answer === 'string' ? input.answer.trim() : '');
  const hint = typeof input.hint === 'string' ? input.hint.trim() : '';
  const ai_hint = typeof input.ai_hint === 'string' ? input.ai_hint.trim() : '';

  if (!category) return { valid: false, error: 'حقل الفئة (category) مطلوب.' };
  if (!VALID_SERVER_CATEGORIES.includes(category)) {
    return { valid: false, error: `الفئة "${category}" غير معروفة في قائمة فئات اللعبة المعتمدة.` };
  }
  if (!question_text) return { valid: false, error: 'حقل نص السؤال (question_text) مطلوب.' };
  if (!approved_answer) return { valid: false, error: 'حقل الإجابة المعتمدة (approved_answer) مطلوب.' };
  if (![200, 400, 600, 800].includes(points)) {
    return { valid: false, error: `قيمة النقاط (${points}) غير صالحة.` };
  }

  // Media Type and Media URL Validation
  const ALLOWED_MEDIA_TYPES = ['none', 'image', 'audio', 'video'];
  let media_type = 'none';
  if (input.media_type !== undefined && input.media_type !== null) {
    if (typeof input.media_type !== 'string') {
      return { valid: false, error: 'نوع الوسائط غير صالح. القيم المسموحة: none, image, audio, video.' };
    }
    const normalizedType = input.media_type.trim().toLowerCase();
    if (!ALLOWED_MEDIA_TYPES.includes(normalizedType)) {
      return { valid: false, error: 'نوع الوسائط غير صالح. القيم المسموحة: none, image, audio, video.' };
    }
    media_type = normalizedType;
  }

  let media_url = null;
  if (media_type !== 'none') {
    const rawUrl = typeof input.media_url === 'string' ? input.media_url.trim() : '';
    if (!rawUrl) {
      return { valid: false, error: 'رابط الوسائط مطلوب عند اختيار نوع وسائط.' };
    }
    if (!isValidHttpUrl(rawUrl)) {
      return { valid: false, error: 'رابط الوسائط غير صالح. يجب أن يبدأ بـ http:// أو https://.' };
    }
    media_url = rawUrl;
  } else {
    media_url = null;
  }

  return {
    valid: true,
    sanitized: { category, points, question_text, approved_answer, hint, ai_hint, media_type, media_url }
  };
}

// =============================================================================
// Helper: PostgREST search filter builder (mirrors Edge Function logic)
// =============================================================================
function buildPostgrestSearchFilter(searchRaw) {
  if (!searchRaw) return null;
  const search = searchRaw.trim();
  if (search.length > 100) {
    throw new Error('نص البحث طويل جداً (الحد الأقصى 100 حرف).');
  }
  if (search.length === 0) return null;
  const sanitized = Array.from(search).filter(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join('');
  const escaped = sanitized.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `question_text.ilike."%${escaped}%",approved_answer.ilike."%${escaped}%"`;
}

// =============================================================================
// NOTE ON PRODUCTION JWT & JWKS TEST SUITE:
// Production cryptographic token verification (RS256 signature, Clerk JWKS,
// issuer pinning, exp/nbf timestamp enforcement, azp claim verification, and
// ADMIN_USER_IDS allowlist check) is authoritatively exercised by the native
// Deno test suite directly importing the production auth module:
//   -> supabase/functions/admin-questions/auth.test.ts
//
// The unit tests below verify the origin parser and azp matching logic locally.
// =============================================================================

test('Issuer Normalization: Normalizes HTTPS URLs and rejects non-HTTPS or invalid URLs', () => {
  assert.equal(normalizeIssuer('https://clerk.example.com/'), 'https://clerk.example.com');
  assert.equal(normalizeIssuer('https://clerk.example.com///'), 'https://clerk.example.com');
  assert.equal(normalizeIssuer('http://clerk.example.com'), null);
  assert.equal(normalizeIssuer('not-a-url'), null);
  assert.equal(normalizeIssuer(''), null);
  assert.equal(normalizeIssuer(null), null);
});

test('AZP Origin Parser: Rejects missing, empty, or whitespace-only configuration', () => {
  const r1 = parseAuthorizedParties(undefined);
  assert.equal(r1.valid, false);
  assert.ok(r1.error.includes('missing or empty'));

  const r2 = parseAuthorizedParties('');
  assert.equal(r2.valid, false);

  const r3 = parseAuthorizedParties('   ');
  assert.equal(r3.valid, false);
});

test('AZP Origin Parser: Rejects configuration with empty entries', () => {
  const r1 = parseAuthorizedParties('https://app1.example, ,https://app2.example');
  assert.equal(r1.valid, false);
  assert.ok(r1.error.includes('empty origin entry'));

  const r2 = parseAuthorizedParties('https://app1.example,');
  assert.equal(r2.valid, false);

  const r3 = parseAuthorizedParties(',https://app1.example');
  assert.equal(r3.valid, false);
});

test('AZP Origin Parser: Rejects invalid origin formats (paths, queries, fragments, wildcards, non-http/https)', () => {
  // Path
  const r1 = parseAuthorizedParties('https://frontend.example/admin');
  assert.equal(r1.valid, false);
  assert.ok(r1.error.includes('origin without a path'));

  // Query
  const r2 = parseAuthorizedParties('https://frontend.example?key=val');
  assert.equal(r2.valid, false);
  assert.ok(r2.error.includes('query parameters'));

  // Fragment
  const r3 = parseAuthorizedParties('https://frontend.example#tab');
  assert.equal(r3.valid, false);

  // Wildcard
  const r4 = parseAuthorizedParties('https://*.example.com');
  assert.equal(r4.valid, false);
  assert.ok(r4.error.includes('wildcard'));

  // Non-http/https
  const r5 = parseAuthorizedParties('ftp://frontend.example');
  assert.equal(r5.valid, false);
});

test('AZP Origin Parser: Successfully parses multiple valid origins and normalizes', () => {
  const r = parseAuthorizedParties(' https://app1.example.com/ , https://app2.example.com ');
  assert.equal(r.valid, true);
  assert.deepEqual(r.parties, ['https://app1.example.com', 'https://app2.example.com']);
});

test('AZP Claim Validation: Rejects missing or non-string azp claims', () => {
  const allowed = ['https://app.example.com'];

  const r1 = validateAuthorizedParty(undefined, allowed);
  assert.equal(r1.authorized, false);
  assert.ok(r1.error.includes('missing authorized party'));

  const r2 = validateAuthorizedParty(null, allowed);
  assert.equal(r2.authorized, false);

  const r3 = validateAuthorizedParty(12345, allowed);
  assert.equal(r3.authorized, false);
  assert.ok(r3.error.includes('Malformed authorized party'));
});

test('AZP Claim Validation: Enforces exact origin match and rejects suffix or subdomain spoofing', () => {
  const allowed = ['https://approved-frontend.example'];

  // Exact match
  const r1 = validateAuthorizedParty('https://approved-frontend.example', allowed);
  assert.equal(r1.authorized, true);

  // Unapproved
  const r2 = validateAuthorizedParty('https://other.example', allowed);
  assert.equal(r2.authorized, false);

  // Hostname with added suffix (spoofing attempt)
  const r3 = validateAuthorizedParty('https://approved-frontend.example.evil.com', allowed);
  assert.equal(r3.authorized, false);

  // Subdomain mismatch
  const r4 = validateAuthorizedParty('https://sub.approved-frontend.example', allowed);
  assert.equal(r4.authorized, false);
});

test('Server Validation: Server rejects unauthorized categories for create, update, and bulk items', () => {
  // 1. Invalid category
  const invalidCatQuestion = {
    category: 'تصنيف_غير_موجود_في_الكتالوج',
    points: 200,
    question_text: 'سؤال تجريبي',
    approved_answer: 'إجابة تجريبية'
  };
  const res1 = serverValidateQuestion(invalidCatQuestion);
  assert.equal(res1.valid, false);
  assert.ok(res1.error.includes('غير معروفة'));

  // 2. Empty category
  const emptyCatQuestion = {
    category: '',
    points: 400,
    question_text: 'سؤال تجريبي',
    approved_answer: 'إجابة'
  };
  const res2 = serverValidateQuestion(emptyCatQuestion);
  assert.equal(res2.valid, false);
  assert.ok(res2.error.includes('حقل الفئة'));

  // 3. Valid recognized category
  const validQuestion = {
    category: 'مشاهير وشخصيات سورية',
    points: 400,
    question_text: 'من هو نزار قباني؟',
    approved_answer: 'شاعر دمشقي'
  };
  const res3 = serverValidateQuestion(validQuestion);
  assert.equal(res3.valid, true);
  assert.equal(res3.sanitized.points, 400);
});

test('Media Validation: Validates media_type and media_url in server question validation', () => {
  const baseValid = {
    category: 'مشاهير وشخصيات سورية',
    points: 400,
    question_text: 'من هو نزار قباني؟',
    approved_answer: 'شاعر دمشقي'
  };

  // 1. Accepts valid media_type: 'none' with null/empty URL (forces media_url = null)
  const r1 = serverValidateQuestion({ ...baseValid, media_type: 'none', media_url: '' });
  assert.equal(r1.valid, true);
  assert.equal(r1.sanitized.media_type, 'none');
  assert.equal(r1.sanitized.media_url, null);

  const r2 = serverValidateQuestion({ ...baseValid, media_type: 'none', media_url: 'https://example.com/ignored.png' });
  assert.equal(r2.valid, true);
  assert.equal(r2.sanitized.media_type, 'none');
  assert.equal(r2.sanitized.media_url, null, 'Must force media_url to null when media_type is none');

  // 2. Accepts valid media_type: 'image' with valid HTTPS URL
  const r3 = serverValidateQuestion({ ...baseValid, media_type: 'image', media_url: 'https://example.com/damascus.jpg' });
  assert.equal(r3.valid, true);
  assert.equal(r3.sanitized.media_type, 'image');
  assert.equal(r3.sanitized.media_url, 'https://example.com/damascus.jpg');

  // 3. Accepts valid audio and video types with valid HTTP/HTTPS URLs
  const rAudio = serverValidateQuestion({ ...baseValid, media_type: 'audio', media_url: 'https://example.com/qudood.mp3' });
  assert.equal(rAudio.valid, true);
  assert.equal(rAudio.sanitized.media_type, 'audio');

  const rVideo = serverValidateQuestion({ ...baseValid, media_type: 'video', media_url: 'https://example.com/clip.mp4' });
  assert.equal(rVideo.valid, true);
  assert.equal(rVideo.sanitized.media_type, 'video');

  // 4. Rejects media_type: 'image' with missing or empty URL
  const r4 = serverValidateQuestion({ ...baseValid, media_type: 'image', media_url: '' });
  assert.equal(r4.valid, false);
  assert.ok(r4.error.includes('رابط الوسائط مطلوب'));

  const r5 = serverValidateQuestion({ ...baseValid, media_type: 'image' });
  assert.equal(r5.valid, false);
  assert.ok(r5.error.includes('رابط الوسائط مطلوب'));

  // 5. Rejects unauthorized media_type values (e.g. 'exe', 'pdf')
  const r6 = serverValidateQuestion({ ...baseValid, media_type: 'exe', media_url: 'https://example.com/file.exe' });
  assert.equal(r6.valid, false);
  assert.ok(r6.error.includes('نوع الوسائط غير صالح'));

  const r7 = serverValidateQuestion({ ...baseValid, media_type: 'pdf', media_url: 'https://example.com/doc.pdf' });
  assert.equal(r7.valid, false);
  assert.ok(r7.error.includes('نوع الوسائط غير صالح'));

  // 6. Rejects non-HTTP/HTTPS URLs when media_type is active
  const r8 = serverValidateQuestion({ ...baseValid, media_type: 'image', media_url: 'ftp://example.com/image.png' });
  assert.equal(r8.valid, false);
  assert.ok(r8.error.includes('رابط الوسائط غير صالح'));

  const r9 = serverValidateQuestion({ ...baseValid, media_type: 'image', media_url: 'not-a-valid-url' });
  assert.equal(r9.valid, false);
  assert.ok(r9.error.includes('رابط الوسائط غير صالح'));
});

test('Search Robustness: PostgREST filter wraps punctuation, quotes, and Arabic safely without breaking grammar', () => {
  // Ordinary Arabic search
  const f1 = buildPostgrestSearchFilter('نزار قباني');
  assert.equal(f1, 'question_text.ilike."%نزار قباني%",approved_answer.ilike."%نزار قباني%"');

  // Commas in search do not split into rogue clauses
  const f2 = buildPostgrestSearchFilter('دمشق, الشام');
  assert.equal(f2, 'question_text.ilike."%دمشق, الشام%",approved_answer.ilike."%دمشق, الشام%"');

  // Quotes and backslashes are escaped
  const f3 = buildPostgrestSearchFilter('مسلسل "صح النوم"');
  assert.equal(f3, 'question_text.ilike."%مسلسل \\"صح النوم\\"%",approved_answer.ilike."%مسلسل \\"صح النوم\\"%"');

  // Parentheses and punctuation
  const f4 = buildPostgrestSearchFilter('قاسيون (دمشق)');
  assert.equal(f4, 'question_text.ilike."%قاسيون (دمشق)%",approved_answer.ilike."%قاسيون (دمشق)%"');

  // Excessive length triggers controlled client error
  assert.throws(() => {
    buildPostgrestSearchFilter('أ'.repeat(105));
  }, /نص البحث طويل جداً/);
});

test('CSV Batch Rejection: Batch with any invalid row is blocked from import', () => {
  const csvContent = 'category,points,question_text,approved_answer\n' +
    '"مشاهير وشخصيات سورية",200,"سؤال سليم 1","إجابة 1"\n' +
    '"فئة مجهولة وغير صالحة",500,"سؤال فاسد","إجابة"\n' +
    '"دراما وتلفزيون سوري",400,"سؤال سليم 2","إجابة 2"';

  const rows = parseRawCSV(csvContent);
  const validation = validateCSVRows(rows);

  assert.equal(validation.success, true);
  assert.equal(validation.validRows.length, 2);
  assert.equal(validation.invalidRows.length, 1);

  // UI Blocking Guard Simulation:
  // If invalidRows.length > 0, import MUST NOT execute!
  const isImportButtonEnabled = validation.invalidRows.length === 0 && validation.validRows.length > 0;
  assert.equal(isImportButtonEnabled, false, 'Import button must be disabled when invalid rows exist!');
});

test('Navigation Safety: Admin Back action preserves active match session without clearing state', () => {
  // Simulate active session state
  const mockActiveSession = {
    id: 'session_test_12345',
    teamA: { name: 'الفريق أ', score: 600 },
    teamB: { name: 'الفريق ب', score: 400 },
    status: 'in_progress'
  };

  let sessionState = mockActiveSession;
  let currentViewState = 'game';
  let previousViewBeforeAdmin = null;

  // 1. User navigates to admin view
  const enterAdmin = () => {
    previousViewBeforeAdmin = currentViewState;
    currentViewState = 'admin';
  };
  enterAdmin();
  assert.equal(currentViewState, 'admin');
  assert.equal(previousViewBeforeAdmin, 'game');
  assert.notEqual(sessionState, null);

  // 2. User clicks Back on admin page (handleAdminBack logic)
  const handleAdminBack = () => {
    if (previousViewBeforeAdmin && previousViewBeforeAdmin !== 'admin') {
      currentViewState = previousViewBeforeAdmin;
    } else if (sessionState) {
      currentViewState = 'game';
    } else {
      currentViewState = 'landing';
    }
  };
  handleAdminBack();

  assert.equal(currentViewState, 'game', 'Must return to game view!');
  assert.equal(sessionState.id, 'session_test_12345', 'Active game session must remain intact!');
});

// =============================================================================
// Helper: Server-side parsePaginationParams (mirrors Edge Function logic)
// =============================================================================
function parsePaginationParams(urlObj) {
  const DEFAULT_LIMIT = 50;
  const MAX_LIMIT = 200;

  const limitRaw = urlObj.searchParams.get("limit") || urlObj.searchParams.get("pageSize");
  const offsetRaw = urlObj.searchParams.get("offset");
  const pageRaw = urlObj.searchParams.get("page");

  let limit = DEFAULT_LIMIT;
  if (limitRaw !== null) {
    const parsedLimit = parseInt(limitRaw, 10);
    if (isNaN(parsedLimit) || parsedLimit < 1) {
      return { valid: false, error: "معامل limit غير صالح. يجب أن يكون رقماً موجباً." };
    }
    limit = Math.min(parsedLimit, MAX_LIMIT);
  }

  let offset = 0;
  if (offsetRaw !== null) {
    const parsedOffset = parseInt(offsetRaw, 10);
    if (isNaN(parsedOffset) || parsedOffset < 0) {
      return { valid: false, error: "معامل offset غير صالح. يجب أن يكون رقماً موجباً أو صفراً." };
    }
    offset = parsedOffset;
  } else if (pageRaw !== null) {
    const parsedPage = parseInt(pageRaw, 10);
    if (isNaN(parsedPage) || parsedPage < 1) {
      return { valid: false, error: "معامل page غير صالح. يجب أن يكون رقماً موجباً يبدأ من 1." };
    }
    offset = (parsedPage - 1) * limit;
  }

  return {
    valid: true,
    params: {
      limit,
      offset,
      page: pageRaw !== null ? parseInt(pageRaw, 10) : Math.floor(offset / limit) + 1,
    },
  };
}

export function parseSortParams(url) {
  const sortByRaw = url.searchParams.get('sort_by') || url.searchParams.get('sortBy');
  const orderRaw = url.searchParams.get('order');

  let sortBy = 'created_at';
  if (sortByRaw !== null && sortByRaw !== '') {
    const normalizedSortBy = sortByRaw.toLowerCase().trim();
    if (normalizedSortBy === 'points' || normalizedSortBy === 'created_at' || normalizedSortBy === 'id') {
      sortBy = normalizedSortBy;
    } else {
      return { valid: false, error: "معامل sort_by غير صالح. القيم المسموحة: 'points' أو 'created_at' أو 'id'." };
    }
  }

  let order = 'desc';
  if (orderRaw !== null && orderRaw !== '') {
    const normalizedOrder = orderRaw.toLowerCase().trim();
    if (normalizedOrder === 'asc' || normalizedOrder === 'desc') {
      order = normalizedOrder;
    } else {
      return { valid: false, error: "معامل order غير صالح. القيم المسموحة: 'asc' أو 'desc'." };
    }
  }

  return {
    valid: true,
    params: {
      sortBy,
      order,
    },
  };
}

test('Server Pagination: Validates and bounds query pagination parameters', () => {
  // Default values
  const r1 = parsePaginationParams(new URL('https://api.example.com/admin-questions'));
  assert.equal(r1.valid, true);
  assert.equal(r1.params.limit, 50);
  assert.equal(r1.params.offset, 0);
  assert.equal(r1.params.page, 1);

  // Custom valid limit and page
  const r2 = parsePaginationParams(new URL('https://api.example.com/admin-questions?limit=25&page=3'));
  assert.equal(r2.valid, true);
  assert.equal(r2.params.limit, 25);
  assert.equal(r2.params.offset, 50);
  assert.equal(r2.params.page, 3);

  // Maximum ceiling enforced
  const r3 = parsePaginationParams(new URL('https://api.example.com/admin-questions?limit=500'));
  assert.equal(r3.valid, true);
  assert.equal(r3.params.limit, 200, 'Must clamp to 200 maximum');

  // Negative limit rejected
  const r4 = parsePaginationParams(new URL('https://api.example.com/admin-questions?limit=-10'));
  assert.equal(r4.valid, false);
  assert.ok(r4.error.includes('limit'));

  // Negative offset rejected
  const r5 = parsePaginationParams(new URL('https://api.example.com/admin-questions?offset=-5'));
  assert.equal(r5.valid, false);
  assert.ok(r5.error.includes('offset'));

  // Invalid page rejected
  const r6 = parsePaginationParams(new URL('https://api.example.com/admin-questions?page=0'));
  assert.equal(r6.valid, false);
  assert.ok(r6.error.includes('page'));
});

test('Server Sorting: Validates and sanitizes sort_by and order parameters', () => {
  // Default values when omitted
  const r1 = parseSortParams(new URL('https://api.example.com/admin-questions'));
  assert.equal(r1.valid, true);
  assert.equal(r1.params.sortBy, 'created_at');
  assert.equal(r1.params.order, 'desc');

  // Valid points ascending
  const r2 = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=points&order=asc'));
  assert.equal(r2.valid, true);
  assert.equal(r2.params.sortBy, 'points');
  assert.equal(r2.params.order, 'asc');

  // Valid points descending
  const r3 = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=points&order=desc'));
  assert.equal(r3.valid, true);
  assert.equal(r3.params.sortBy, 'points');
  assert.equal(r3.params.order, 'desc');

  // Valid created_at ascending
  const r4 = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=created_at&order=asc'));
  assert.equal(r4.valid, true);
  assert.equal(r4.params.sortBy, 'created_at');
  assert.equal(r4.params.order, 'asc');

  // CamelCase alias sortBy supported
  const r5 = parseSortParams(new URL('https://api.example.com/admin-questions?sortBy=points&order=desc'));
  assert.equal(r5.valid, true);
  assert.equal(r5.params.sortBy, 'points');
  assert.equal(r5.params.order, 'desc');

  // Valid id descending supported
  const rId = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=id&order=desc'));
  assert.equal(rId.valid, true);
  assert.equal(rId.params.sortBy, 'id');
  assert.equal(rId.params.order, 'desc');

  // Case-insensitivity supported
  const r6 = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=POINTS&order=ASC'));
  assert.equal(r6.valid, true);
  assert.equal(r6.params.sortBy, 'points');
  assert.equal(r6.params.order, 'asc');

  // Invalid sort_by rejected
  const r8 = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=question_text'));
  assert.equal(r8.valid, false);
  assert.ok(r8.error.includes('sort_by'));

  const r9 = parseSortParams(new URL('https://api.example.com/admin-questions?sort_by=DROP%20TABLE'));
  assert.equal(r9.valid, false);
  assert.ok(r9.error.includes('sort_by'));

  // Invalid order rejected
  const r10 = parseSortParams(new URL('https://api.example.com/admin-questions?order=random'));
  assert.equal(r10.valid, false);
  assert.ok(r10.error.includes('order'));

  const r11 = parseSortParams(new URL('https://api.example.com/admin-questions?order=descending'));
  assert.equal(r11.valid, false);
  assert.ok(r11.error.includes('order'));
});

test('Session Retention: F5 Browser reload in admin view preserves active session and resumes match', () => {
  // Simulate active session state
  const mockActiveSession = {
    id: 'session_reload_test',
    teamA: { name: 'الفريق أ', score: 800 },
    teamB: { name: 'الفريق ب', score: 600 },
    status: 'in_progress'
  };

  // Mock sessionStorage map
  const mockStorage = new Map();
  const mockSessionStorage = {
    getItem: (k) => mockStorage.get(k) ?? null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
  };

  // 1. In active match, session saved
  mockSessionStorage.setItem('men_kada_active_session', JSON.stringify(mockActiveSession));
  mockSessionStorage.setItem('men_kada_current_view', 'game');

  // 2. User navigates to admin view: session is retained in storage
  mockSessionStorage.setItem('men_kada_active_session', JSON.stringify(mockActiveSession));
  mockSessionStorage.setItem('men_kada_current_view', 'admin');
  mockSessionStorage.setItem('men_kada_prev_admin_view', 'game');

  // 3. User refreshes browser (F5) while on admin page
  const restoredSessionJson = mockSessionStorage.getItem('men_kada_active_session');
  const restoredView = mockSessionStorage.getItem('men_kada_current_view');
  const restoredPrevView = mockSessionStorage.getItem('men_kada_prev_admin_view');

  assert.equal(restoredView, 'admin');
  assert.notEqual(restoredSessionJson, null);
  const restoredSession = JSON.parse(restoredSessionJson);
  assert.equal(restoredSession.id, 'session_reload_test');

  // 4. In Admin view, clicking Back returns to game view without session loss
  let currentViewState = 'admin';
  const handleAdminBack = () => {
    mockSessionStorage.removeItem('men_kada_prev_admin_view');
    if (restoredPrevView && restoredPrevView !== 'admin') {
      currentViewState = restoredPrevView;
    } else if (restoredSession) {
      currentViewState = 'game';
    } else {
      currentViewState = 'landing';
    }
  };
  handleAdminBack();

  assert.equal(currentViewState, 'game', 'Must resume match on game view!');
  assert.equal(restoredSession.id, 'session_reload_test', 'Session data must remain intact!');
});

// =============================================================================
// CORS Policy & Edge Function Security Tests (Batch 1: Secure CORS Implementation)
// =============================================================================

test('CORS Allowlist Parser: Correctly parses configured production origin and trims whitespace', () => {
  const res = parseCorsAllowedOrigins('https://men-kada.vercel.app');
  assert.equal(res.valid, true);
  assert.deepEqual(res.origins, ['https://men-kada.vercel.app']);

  // Whitespace around configured origin
  const resWhitespace = parseCorsAllowedOrigins('   https://men-kada.vercel.app   ');
  assert.equal(resWhitespace.valid, true);
  assert.deepEqual(resWhitespace.origins, ['https://men-kada.vercel.app']);
});

test('CORS Allowlist Parser: Parses multiple comma-separated origins with whitespace trimming', () => {
  const raw = '  https://men-kada.vercel.app  ,  http://localhost:5173  ,  https://preview.vercel.app  ';
  const res = parseCorsAllowedOrigins(raw);
  assert.equal(res.valid, true);
  assert.deepEqual(res.origins, [
    'https://men-kada.vercel.app',
    'http://localhost:5173',
    'https://preview.vercel.app'
  ]);
});

test('CORS Allowlist Parser: Fails closed when CORS_ALLOWED_ORIGINS is missing, empty, or whitespace-only', () => {
  assert.equal(parseCorsAllowedOrigins(undefined).valid, false);
  assert.equal(parseCorsAllowedOrigins(null).valid, false);
  assert.equal(parseCorsAllowedOrigins('').valid, false);
  assert.equal(parseCorsAllowedOrigins('    ').valid, false);
  assert.deepEqual(parseCorsAllowedOrigins(undefined).origins, []);
  assert.deepEqual(parseCorsAllowedOrigins('').origins, []);
});

test('CORS Allowlist Parser: Fails closed on malformed values, paths, queries, fragments, and wildcards', () => {
  // Wildcard origins
  const wild1 = parseCorsAllowedOrigins('*');
  assert.equal(wild1.valid, false);
  assert.ok(wild1.error.includes('wildcard'));

  const wild2 = parseCorsAllowedOrigins('https://*.vercel.app');
  assert.equal(wild2.valid, false);
  assert.ok(wild2.error.includes('wildcard'));

  // Path in origin
  const path1 = parseCorsAllowedOrigins('https://men-kada.vercel.app/admin');
  assert.equal(path1.valid, false);
  assert.ok(path1.error.includes('path'));

  // Trailing slash in origin
  const trailing1 = parseCorsAllowedOrigins('https://men-kada.vercel.app/');
  assert.equal(trailing1.valid, false);
  assert.ok(trailing1.error.includes('trailing slash'));

  // Query parameter
  const query1 = parseCorsAllowedOrigins('https://men-kada.vercel.app?auth=1');
  assert.equal(query1.valid, false);
  assert.ok(query1.error.includes('query'));

  // Fragment
  const frag1 = parseCorsAllowedOrigins('https://men-kada.vercel.app#token');
  assert.equal(frag1.valid, false);
  assert.ok(frag1.error.includes('fragment'));

  // Empty entries / double commas
  const doubleComma = parseCorsAllowedOrigins('https://men-kada.vercel.app,,http://localhost:5173');
  assert.equal(doubleComma.valid, false);
  assert.ok(doubleComma.error.includes('empty origin'));

  // Non-http/https protocol
  const ftp = parseCorsAllowedOrigins('ftp://men-kada.vercel.app');
  assert.equal(ftp.valid, false);
  assert.ok(ftp.error.includes('protocol'));
});

test('CORS Origin Matcher: Exact matching allows valid origin and strictly blocks lookalikes and mismatches', () => {
  const allowedOrigins = ['https://men-kada.vercel.app'];

  // 1. Configured production origin is allowed
  assert.equal(isOriginAllowed('https://men-kada.vercel.app', allowedOrigins), true);

  // 2. Unlisted origin is denied
  assert.equal(isOriginAllowed('https://untrusted.example', allowedOrigins), false);

  // 3. Lookalike suffix-spoofed origin is denied
  assert.equal(isOriginAllowed('https://men-kada.vercel.app.attacker.example', allowedOrigins), false);

  // 4. Subdomain spoofing is denied
  assert.equal(isOriginAllowed('https://attacker.men-kada.vercel.app', allowedOrigins), false);

  // 5. Scheme mismatch is denied
  assert.equal(isOriginAllowed('http://men-kada.vercel.app', allowedOrigins), false);

  // 6. Port mismatch is denied
  assert.equal(isOriginAllowed('https://men-kada.vercel.app:8443', allowedOrigins), false);

  // 7. Substring is denied
  assert.equal(isOriginAllowed('https://men-kada.vercel', allowedOrigins), false);

  // 8. Missing, empty, or "null" origin is denied
  assert.equal(isOriginAllowed(null, allowedOrigins), false);
  assert.equal(isOriginAllowed(undefined, allowedOrigins), false);
  assert.equal(isOriginAllowed('', allowedOrigins), false);
  assert.equal(isOriginAllowed('null', allowedOrigins), false);
});

test('CORS Header Builder: Allowed origin receives exact origin, Vary: Origin, and necessary methods/headers', () => {
  const origin = 'https://men-kada.vercel.app';
  const headers = buildCorsHeaders(origin, true);

  // Exact origin, never wildcard '*'
  assert.equal(headers['Access-Control-Allow-Origin'], 'https://men-kada.vercel.app');
  assert.notEqual(headers['Access-Control-Allow-Origin'], '*');

  // Vary header
  assert.equal(headers['Vary'], 'Origin');

  // Allowed methods match adminService requirements
  assert.equal(headers['Access-Control-Allow-Methods'], ALLOWED_CORS_METHODS);
  assert.ok(headers['Access-Control-Allow-Methods'].includes('GET'));
  assert.ok(headers['Access-Control-Allow-Methods'].includes('POST'));
  assert.ok(headers['Access-Control-Allow-Methods'].includes('PUT'));
  assert.ok(headers['Access-Control-Allow-Methods'].includes('DELETE'));
  assert.ok(headers['Access-Control-Allow-Methods'].includes('OPTIONS'));

  // Allowed headers
  assert.equal(headers['Access-Control-Allow-Headers'], ALLOWED_CORS_HEADERS);
  assert.ok(headers['Access-Control-Allow-Headers'].includes('Authorization'));
  assert.ok(headers['Access-Control-Allow-Headers'].includes('Content-Type'));

  // Max-Age
  assert.equal(headers['Access-Control-Max-Age'], CORS_MAX_AGE);

  // No credentials header (not needed by admin client)
  assert.equal(headers['Access-Control-Allow-Credentials'], undefined);
});

test('CORS Header Builder: Disallowed or missing origin omits Access-Control-Allow-Origin', () => {
  // Disallowed origin
  const disallowedHeaders = buildCorsHeaders('https://attacker.example', false);
  assert.equal(disallowedHeaders['Access-Control-Allow-Origin'], undefined);
  assert.equal(disallowedHeaders['Access-Control-Allow-Methods'], undefined);
  assert.equal(disallowedHeaders['Vary'], 'Origin');

  // Null origin
  const nullHeaders = buildCorsHeaders(null, false);
  assert.equal(nullHeaders['Access-Control-Allow-Origin'], undefined);
  assert.equal(nullHeaders['Vary'], 'Origin');
});

test('CORS Lifecycle: Preflight (OPTIONS) handles allowed and disallowed origins without auth or DB', async () => {
  // Simulation of Edge Function request dispatcher using the actual cors.ts module logic
  function simulateEdgeFunction(req, envConfig) {
    let authChecked = false;
    let dbClientCreated = false;

    const originHeader = req.headers.get('Origin');
    const corsParsed = parseCorsAllowedOrigins(envConfig);
    const originAllowed = corsParsed.valid && isOriginAllowed(originHeader, corsParsed.origins);
    const corsHeaders = buildCorsHeaders(originHeader, originAllowed);

    function jsonResponse(data, status = 200) {
      return {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        body: data,
        authChecked,
        dbClientCreated
      };
    }

    // 1. Preflight OPTIONS
    if (req.method === 'OPTIONS') {
      if (!originAllowed) {
        return {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
          body: { success: false, error: 'CORS origin denied' },
          authChecked,
          dbClientCreated
        };
      }
      return {
        status: 204,
        headers: corsHeaders,
        body: null,
        authChecked,
        dbClientCreated
      };
    }

    // Browser request with unallowed origin
    if (originHeader && !originAllowed) {
      return {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
        body: { success: false, error: 'CORS origin denied' },
        authChecked,
        dbClientCreated
      };
    }

    // 2. Auth check
    authChecked = true;
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer valid_token')) {
      return jsonResponse({ success: false, error: 'Unauthorized' }, 401);
    }

    // 3. Privileged DB Client
    dbClientCreated = true;
    return jsonResponse({ success: true, data: [] }, 200);
  }

  const validEnv = 'https://men-kada.vercel.app';

  // Case 9: Allowed preflight returns 204 with required headers and methods
  const allowedPreflightReq = new Request('https://api.supabase.co/functions/v1/admin-questions', {
    method: 'OPTIONS',
    headers: {
      'Origin': 'https://men-kada.vercel.app',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type'
    }
  });
  const preflightRes = simulateEdgeFunction(allowedPreflightReq, validEnv);
  assert.equal(preflightRes.status, 204);
  assert.equal(preflightRes.headers['Access-Control-Allow-Origin'], 'https://men-kada.vercel.app');
  assert.equal(preflightRes.headers['Access-Control-Allow-Methods'], ALLOWED_CORS_METHODS);
  assert.equal(preflightRes.headers['Vary'], 'Origin');
  // Case 13: Preflight does NOT invoke authentication or create a privileged Supabase client
  assert.equal(preflightRes.authChecked, false);
  assert.equal(preflightRes.dbClientCreated, false);

  // Case 10: Disallowed preflight returns 403 and does NOT receive permissive CORS headers
  const disallowedPreflightReq = new Request('https://api.supabase.co/functions/v1/admin-questions', {
    method: 'OPTIONS',
    headers: {
      'Origin': 'https://men-kada.vercel.app.attacker.example',
      'Access-Control-Request-Method': 'POST'
    }
  });
  const disallowedPreflightRes = simulateEdgeFunction(disallowedPreflightReq, validEnv);
  assert.equal(disallowedPreflightRes.status, 403);
  assert.equal(disallowedPreflightRes.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(disallowedPreflightRes.headers['Vary'], 'Origin');
  assert.equal(disallowedPreflightRes.authChecked, false);
  assert.equal(disallowedPreflightRes.dbClientCreated, false);

  // Case 7 & 10: Preflight with missing CORS config fails closed with 403
  const missingConfigPreflightRes = simulateEdgeFunction(allowedPreflightReq, '');
  assert.equal(missingConfigPreflightRes.status, 403);
  assert.equal(missingConfigPreflightRes.headers['Access-Control-Allow-Origin'], undefined);

  // Case 11: Allowed-origin success response contains exact CORS headers and Vary: Origin
  const allowedSuccessReq = new Request('https://api.supabase.co/functions/v1/admin-questions', {
    method: 'GET',
    headers: {
      'Origin': 'https://men-kada.vercel.app',
      'Authorization': 'Bearer valid_token'
    }
  });
  const successRes = simulateEdgeFunction(allowedSuccessReq, validEnv);
  assert.equal(successRes.status, 200);
  assert.equal(successRes.headers['Access-Control-Allow-Origin'], 'https://men-kada.vercel.app');
  assert.equal(successRes.headers['Vary'], 'Origin');
  assert.equal(successRes.authChecked, true);
  assert.equal(successRes.dbClientCreated, true);

  // Case 12: Allowed-origin error responses preserve the expected CORS headers
  const allowedErrorReq = new Request('https://api.supabase.co/functions/v1/admin-questions', {
    method: 'GET',
    headers: {
      'Origin': 'https://men-kada.vercel.app',
      'Authorization': 'Bearer invalid_or_missing_token'
    }
  });
  const errorRes = simulateEdgeFunction(allowedErrorReq, validEnv);
  assert.equal(errorRes.status, 401);
  assert.equal(errorRes.headers['Access-Control-Allow-Origin'], 'https://men-kada.vercel.app');
  assert.equal(errorRes.headers['Vary'], 'Origin');
  assert.equal(errorRes.authChecked, true);
  assert.equal(errorRes.dbClientCreated, false);

  // Case: Disallowed actual request returns 403 and omits Access-Control-Allow-Origin
  const disallowedReq = new Request('https://api.supabase.co/functions/v1/admin-questions', {
    method: 'POST',
    headers: {
      'Origin': 'https://attacker.example',
      'Authorization': 'Bearer valid_token'
    }
  });
  const disallowedRes = simulateEdgeFunction(disallowedReq, validEnv);
  assert.equal(disallowedRes.status, 403);
  assert.equal(disallowedRes.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(disallowedRes.headers['Vary'], 'Origin');
  assert.equal(disallowedRes.authChecked, false);
  assert.equal(disallowedRes.dbClientCreated, false);

  // Case: Direct non-browser request without Origin header (curl / service) proceeds to auth
  const directReq = new Request('https://api.supabase.co/functions/v1/admin-questions', {
    method: 'GET',
    headers: {
      'Authorization': 'Bearer valid_token'
    }
  });
  const directRes = simulateEdgeFunction(directReq, validEnv);
  assert.equal(directRes.status, 200);
  assert.equal(directRes.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(directRes.headers['Vary'], 'Origin');
  assert.equal(directRes.authChecked, true);
  assert.equal(directRes.dbClientCreated, true);
});

test('JWKS Resolver Lifecycle: Resolver is reused for identical issuer and strictly isolated across different issuers', () => {
  const cache = new Map();
  function getResolver(issuer) {
    let resolver = cache.get(issuer);
    if (!resolver) {
      resolver = { issuerUrl: issuer, instanceId: Math.random() };
      cache.set(issuer, resolver);
    }
    return resolver;
  }

  const res1 = getResolver('https://clerk.trusted-domain.org');
  const res2 = getResolver('https://clerk.trusted-domain.org');
  assert.equal(res1, res2, 'Same issuer must return identical resolver instance');

  const resOther = getResolver('https://clerk.different-tenant.org');
  assert.notEqual(res1, resOther, 'Different issuers must receive isolated resolver instances');
  assert.equal(cache.size, 2);

  cache.clear();
  assert.equal(cache.size, 0);
});

// =============================================================================
// Production Text Normalization & Duplicate Prevention (from dedup.ts and csvParser.js)
// =============================================================================

test('Duplicate Prevention: normalizeArabicText unifies all variations', () => {
  // Whitespace
  assert.equal(normalizeArabicText('  سؤال   تجريبي  '), 'سؤال تجريبي');
  // Tashkeel
  assert.equal(normalizeArabicText('مَن هُوَ نِزَارُ قَبَّانِي؟'), 'من هو نزار قباني');
  // Punctuation
  assert.equal(
    normalizeArabicText('سؤال: هل دمشق, أقدم مدينة... في العالم؟! - نعم.'),
    'سؤال هل دمشق اقدم مدينه في العالم نعم'
  );
  // Hamzas
  assert.equal(normalizeArabicText('أين إبراهيم وآدم'), 'اين ابراهيم وادم');
  // Taa marbuta and haa
  assert.equal(normalizeArabicText('معاوية وعمارة'), 'معاويه وعماره');
  // Alif maqsura and yaa
  assert.equal(normalizeArabicText('دمشقى وعلى'), 'دمشقي وعلي');
  // Non-string inputs
  assert.equal(normalizeArabicText(null), '');
  assert.equal(normalizeArabicText(undefined), '');
  assert.equal(normalizeArabicText(123), '');
});

test('isUniqueViolation: Accurately identifies normalized_text unique constraints vs unrelated unique constraints and generic errors', () => {
  // Target normalized_text constraint violations (must return true -> mapped to 409)
  assert.equal(isUniqueViolation({ code: '23505', message: 'duplicate key value violates unique constraint "uq_questions_normalized_text"' }), true);
  assert.equal(isUniqueViolation({ code: 23505, message: 'duplicate key value violates unique constraint "idx_questions_normalized_text"' }), true);
  assert.equal(isUniqueViolation({ code: '23505', details: 'Key (normalized_text)=(test) already exists.' }), true);
  assert.equal(isUniqueViolation({ code: '23505', message: 'duplicate key value violates unique constraint "uq_questions_normalized_text"', details: 'Key (normalized_text)=(test) already exists.' }), true);

  // Unrelated unique constraint violations on other columns/tables (must return false -> mapped to 500)
  assert.equal(isUniqueViolation({ code: '23505', message: 'duplicate key value violates unique constraint "questions_pkey"', details: 'Key (id)=(42) already exists.' }), false);
  assert.equal(isUniqueViolation({ code: '23505', message: 'duplicate key value violates unique constraint "users_email_key"' }), false);
  assert.equal(isUniqueViolation({ code: '23505', details: 'Key (sku)=(item_99) already exists.' }), false);
  assert.equal(isUniqueViolation({ code: '23505', message: 'anything unrelated' }), false);

  // Negative matches (syntax errors, relation missing, connection failure, not-null violations)
  assert.equal(isUniqueViolation({ code: '42P01', message: 'relation questions does not exist' }), false);
  assert.equal(isUniqueViolation({ code: '23502', message: 'null value in column violates not-null constraint' }), false);
  assert.equal(isUniqueViolation({ code: '08006', message: 'connection failure' }), false);
  assert.equal(isUniqueViolation({ message: 'Internal Server Error' }), false);
  assert.equal(isUniqueViolation({ details: 'Some random detail message' }), false);
  assert.equal(isUniqueViolation(null), false);
  assert.equal(isUniqueViolation(undefined), false);
});

test('CORS Policy: fail-closed environment matrix enforces localhost rejection for production, missing, and unknown environments', () => {
  // 1. isExplicitDevEnvironment identification
  assert.equal(isExplicitDevEnvironment('development'), true);
  assert.equal(isExplicitDevEnvironment('DEVELOPMENT'), true);
  assert.equal(isExplicitDevEnvironment(' dev '), true);
  assert.equal(isExplicitDevEnvironment('test'), true);
  assert.equal(isExplicitDevEnvironment('local'), true);

  assert.equal(isExplicitDevEnvironment('production'), false);
  assert.equal(isExplicitDevEnvironment('prod'), false);
  assert.equal(isExplicitDevEnvironment('staging'), false);
  assert.equal(isExplicitDevEnvironment('unknown'), false);
  assert.equal(isExplicitDevEnvironment(''), false);
  assert.equal(isExplicitDevEnvironment(undefined), false);
  assert.equal(isExplicitDevEnvironment(null), false);

  const rawConfig = 'https://men-kada.vercel.app,http://localhost:5173';

  // 2. Production mode: localhost is filtered out, official Vercel origin preserved
  const prodParsed = parseCorsAllowedOrigins(rawConfig, { disallowLocalhost: !isExplicitDevEnvironment('production') });
  assert.equal(prodParsed.valid, true);
  assert.deepEqual(prodParsed.origins, ['https://men-kada.vercel.app']);
  assert.equal(isOriginAllowed('http://localhost:5173', prodParsed.origins), false);
  assert.equal(isOriginAllowed('https://men-kada.vercel.app', prodParsed.origins), true);

  // 3. Missing ENVIRONMENT: fail-closed, localhost filtered out, official Vercel origin preserved
  const missingParsed = parseCorsAllowedOrigins(rawConfig, { disallowLocalhost: !isExplicitDevEnvironment('') });
  assert.equal(missingParsed.valid, true);
  assert.deepEqual(missingParsed.origins, ['https://men-kada.vercel.app']);
  assert.equal(isOriginAllowed('http://localhost:5173', missingParsed.origins), false);
  assert.equal(isOriginAllowed('https://men-kada.vercel.app', missingParsed.origins), true);

  // 4. Unknown ENVIRONMENT (e.g. staging): fail-closed, localhost filtered out
  const unknownParsed = parseCorsAllowedOrigins(rawConfig, { disallowLocalhost: !isExplicitDevEnvironment('staging') });
  assert.equal(unknownParsed.valid, true);
  assert.deepEqual(unknownParsed.origins, ['https://men-kada.vercel.app']);
  assert.equal(isOriginAllowed('http://localhost:5173', unknownParsed.origins), false);
  assert.equal(isOriginAllowed('https://men-kada.vercel.app', unknownParsed.origins), true);

  // 5. Explicit development mode: localhost and official origin are both allowed
  const devParsed = parseCorsAllowedOrigins(rawConfig, { disallowLocalhost: !isExplicitDevEnvironment('development') });
  assert.equal(devParsed.valid, true);
  assert.deepEqual(devParsed.origins, ['https://men-kada.vercel.app', 'http://localhost:5173']);
  assert.equal(isOriginAllowed('http://localhost:5173', devParsed.origins), true);
  assert.equal(isOriginAllowed('https://men-kada.vercel.app', devParsed.origins), true);

  // 6. Unauthorized external origin: rejected across all environments
  assert.equal(isOriginAllowed('https://attacker.example', prodParsed.origins), false);
  assert.equal(isOriginAllowed('https://attacker.example', devParsed.origins), false);
  assert.equal(isOriginAllowed('https://attacker.example', missingParsed.origins), false);
});

test('Bulk Import: validateCSVRows identifies intra-batch duplicate and preserves original CSV line numbers with blank lines', () => {
  const rawCSV = `category,points,question_text,approved_answer
"مشاهير وشخصيات سورية",200,"ما هي عاصمة سوريا؟","دمشق"

"مشاهير وشخصيات سورية",400,"مَا هِيَ عَاصِمَةُ سُورِيَا","دمشق"`;

  const parsed = parseRawCSV(rawCSV);
  const res = validateCSVRows(parsed);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.invalidRows.length, 1);
  assert.equal(res.internalDuplicates, 1);
  // Line 1 is header, Line 2 is question 1, Line 3 is blank, Line 4 is question 2
  assert.equal(res.invalidRows[0].rowNumber, 4, 'Must pinpoint line 4 in the original file despite blank line 3');
  assert.ok(res.invalidRows[0].errors[0].includes('مطابق للسطر 2'));
});

test('Bulk Import: validateCSVRows correctly identifies duplicates against existing DB questions', () => {
  const existingQuestions = [
    { id: 42, question_text: 'من هو نزار قباني؟' }
  ];
  const rawCSV = `category,points,question_text,approved_answer
"مشاهير وشخصيات سورية",200,"مَنْ هُوَ نِزَارُ قَبَّانِي؟","شاعر دمشقي"`;

  const parsed = parseRawCSV(rawCSV);
  const res = validateCSVRows(parsed, existingQuestions);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 0);
  assert.equal(res.invalidRows.length, 1);
  assert.equal(res.dbDuplicates, 1);
  assert.ok(res.invalidRows[0].errors[0].includes('المعرف: 42'));
});

// =============================================================================
// Standalone Near-Duplicate Detection Algorithm Unit Tests (dedup.ts)
// =============================================================================

test('dedup: Enhanced normalizeArabicText strips Tatweel, zero-width chars, and unifies Persian keyboard variants', () => {
  // Tatweel / Kashida
  assert.equal(normalizeArabicText('ســــؤال تــجــريــبـي'), 'سؤال تجريبي');
  assert.equal(normalizeArabicText('مـــن هـــو'), 'من هو');

  // Persian/Urdu variants (Kaf \u06A9 -> \u0643, Yeh \u06CC -> \u064A)
  assert.equal(normalizeArabicText('كتاب'), normalizeArabicText('کتاب'));
  assert.equal(normalizeArabicText('علي'), normalizeArabicText('علی'));

  // Zero-width characters
  assert.equal(normalizeArabicText('سؤال\u200Cتجريبي'), 'سؤال تجريبي');
});

test('dedup: levenshteinDistance calculates exact edit distance', () => {
  assert.equal(levenshteinDistance('دمشق', 'دمشق'), 0);
  assert.equal(levenshteinDistance('دمشق', 'دمشقي'), 1);
  assert.equal(levenshteinDistance('سوريا', 'سوريل'), 1);
  assert.equal(levenshteinDistance('مسلسل', 'مسلسلات'), 2);
  assert.equal(levenshteinDistance('', 'دمشق'), 4);
});

test('dedup: wordJaccardSimilarity calculates word overlap ratio', () => {
  assert.equal(wordJaccardSimilarity('عاصمة سوريا الفيحاء', 'عاصمة سوريا الفيحاء'), 1.0);
  assert.equal(wordJaccardSimilarity('عاصمة سوريا', 'دمشق الاموي'), 0.0);
  // 3 words in common out of 4 total words -> 3/4 = 0.75
  assert.equal(wordJaccardSimilarity('ما هي عاصمة سوريا', 'ما هي عاصمة'), 0.75);
});

test('dedup: areAnswersEquivalent matches identical, normalized, whitespace, and leading-al answers', () => {
  // Exact and normalized
  assert.equal(areAnswersEquivalent('دمشق', 'دمشق'), true);
  assert.equal(areAnswersEquivalent('دِمَشْقُ؟', 'دمشق'), true);

  // Spacing variants (e.g. "دريد لحام" vs "دريدلحام")
  assert.equal(areAnswersEquivalent('دريد لحام', 'دريدلحام'), true);

  // Definite article "ال"
  assert.equal(areAnswersEquivalent('شاورما', 'الشاورما'), true);
  assert.equal(areAnswersEquivalent('اموي', 'الاموي'), true);

  // 1-character typo on long answer (len >= 5)
  assert.equal(areAnswersEquivalent('ياسر العظمة', 'ياسر العظمه'), true);

  // Different answers
  assert.equal(areAnswersEquivalent('دمشق', 'حلب'), false);
  assert.equal(areAnswersEquivalent('نزار قباني', 'دريد لحام'), false);
  assert.equal(areAnswersEquivalent('', 'دمشق'), false);
  assert.equal(areAnswersEquivalent(null, 'دمشق'), false);
});

test('dedup: extractQuestionCore strips interrogative prefixes', () => {
  assert.equal(extractQuestionCore('ما هي عاصمه سوريا'), 'عاصمه سوريا');
  assert.equal(extractQuestionCore('ما اسم عاصمه سوريا'), 'عاصمه سوريا');
  assert.equal(extractQuestionCore('من هو نزار قباني'), 'نزار قباني');
  assert.equal(extractQuestionCore('اين يقع قصر العظم'), 'قصر العظم');
  assert.equal(extractQuestionCore('كم عدد محافظات سوريا'), 'محافظات سوريا');
});

test('dedup: isNearDuplicateQuestion identifies 1-char difference, typos, and core matches', () => {
  // 1-character typo with minLen >= 6
  const r1 = isNearDuplicateQuestion('ما هي عاصمه سوريا', 'ما هي عاصمه سوريل');
  assert.equal(r1.isNear, true);
  assert.ok(r1.reason.includes('حرف واحد'));

  // Missing space
  const r2 = isNearDuplicateQuestion('ما هي عاصمه سوريا', 'ماهي عاصمه سوريا');
  assert.equal(r2.isNear, true);

  // 2-character difference on longer question (len >= 12)
  const r3 = isNearDuplicateQuestion('من هو مؤلف مسلسل مرايا', 'من هو مؤلف مسلسلات مرايا');
  assert.equal(r3.isNear, true);

  // Core match with different interrogative
  const r4 = isNearDuplicateQuestion('ما هي عاصمه سوريا', 'ما اسم عاصمه سوريا');
  assert.equal(r4.isNear, true);
  assert.ok(r4.reason.includes('جوهر السؤال'));

  // Different questions
  const r5 = isNearDuplicateQuestion('ما هي عاصمه سوريا', 'اين يقع الجامع الاموي');
  assert.equal(r5.isNear, false);
});

test('dedup: detectDuplicateOrNearDuplicate catches 1-character change bug when answers match', () => {
  const existingList = [
    { id: 10, question_text: 'ما هي عاصمة سوريا؟', approved_answer: 'دمشق' },
    { id: 20, question_text: 'من هو نزار قباني؟', approved_answer: 'شاعر سوري' }
  ];

  // BUG REPRODUCTION: 1-character typo with same answer MUST BE REJECTED
  const res1 = detectDuplicateOrNearDuplicate(
    { question_text: 'ما هي عاصمة سوريل؟', approved_answer: 'دمشق' },
    existingList
  );
  assert.equal(res1.isDuplicate, true);
  assert.equal(res1.matchType, 'near_duplicate_same_answer');
  assert.equal(res1.matchedQuestion.id, 10);
  assert.ok(res1.reason.includes('10'));

  // Space deletion with same answer
  const res2 = detectDuplicateOrNearDuplicate(
    { question_text: 'ماهي عاصمة سوريا؟', approved_answer: 'دمشق' },
    existingList
  );
  assert.equal(res2.isDuplicate, true);
  assert.equal(res2.matchType, 'near_duplicate_same_answer');
  assert.equal(res2.matchedQuestion.id, 10);

  // Minor wording change with same answer
  const res3 = detectDuplicateOrNearDuplicate(
    { question_text: 'ما اسم عاصمة سوريا؟', approved_answer: 'دمشق' },
    existingList
  );
  assert.equal(res3.isDuplicate, true);
  assert.equal(res3.matchType, 'near_duplicate_same_answer');
  assert.equal(res3.matchedQuestion.id, 10);
});

test('dedup: detectDuplicateOrNearDuplicate preserves legitimate different questions sharing the same answer', () => {
  const existingList = [
    { id: 10, question_text: 'ما هي عاصمة سوريا؟', approved_answer: 'دمشق' },
    { id: 30, question_text: 'من هو بطل مسلسل صح النوم؟', approved_answer: 'دريد لحام' },
    { id: 40, question_text: 'من هو أبو تمام؟', approved_answer: 'شاعر' }
  ];

  // Negative 1: Capital of Syria vs Location of Umayyad Mosque (both "دمشق")
  const res1 = detectDuplicateOrNearDuplicate(
    { question_text: 'أين يقع الجامع الأموي؟', approved_answer: 'دمشق' },
    existingList
  );
  assert.equal(res1.isDuplicate, false);
  assert.equal(res1.matchType, 'none');

  // Negative 2: Oldest inhabited capital vs Capital of Syria (both "دمشق")
  const res2 = detectDuplicateOrNearDuplicate(
    { question_text: 'ما هي أقدم عاصمة مأهولة في التاريخ؟', approved_answer: 'دمشق' },
    existingList
  );
  assert.equal(res2.isDuplicate, false);
  assert.equal(res2.matchType, 'none');

  // Negative 3: Actor starred in Sah Al-Nawm vs Director of Al-Hudood film (both "دريد لحام")
  const res3 = detectDuplicateOrNearDuplicate(
    { question_text: 'من هو مخرج فيلم الحدود؟', approved_answer: 'دريد لحام' },
    existingList
  );
  assert.equal(res3.isDuplicate, false);
  assert.equal(res3.matchType, 'none');

  // Negative 4: Abu Tammam vs Abu Firas (both "شاعر")
  const res4 = detectDuplicateOrNearDuplicate(
    { question_text: 'من هو أبو فراس؟', approved_answer: 'شاعر' },
    existingList
  );
  assert.equal(res4.isDuplicate, false);
  assert.equal(res4.matchType, 'none');
});

test('dedup: detectDuplicateOrNearDuplicate handles short questions and prevents false positives', () => {
  const existingList = [
    { id: 50, question_text: 'من هو سليم؟', approved_answer: 'تاجر' },
    { id: 60, question_text: 'ما هو لون البحر؟', approved_answer: 'أزرق' }
  ];

  // Short distinct questions: "من هو سليم؟" vs "من هو نديم؟" sharing answer "تاجر"
  const res1 = detectDuplicateOrNearDuplicate(
    { question_text: 'من هو نديم؟', approved_answer: 'تاجر' },
    existingList
  );
  assert.equal(res1.isDuplicate, false, 'Must not falsely flag 2-char name difference on short question');

  // "ما هو لون السماء؟" vs "ما هو لون البحر؟" sharing answer "أزرق"
  const res2 = detectDuplicateOrNearDuplicate(
    { question_text: 'ما هو لون السماء؟', approved_answer: 'أزرق' },
    existingList
  );
  assert.equal(res2.isDuplicate, false, 'Must not falsely flag color of sky vs sea');
});

test('dedup: detectDuplicateOrNearDuplicate honors excludeId for update without self-conflict', () => {
  const existingList = [
    { id: 10, question_text: 'ما هي عاصمة سوريا؟', approved_answer: 'دمشق' },
    { id: 20, question_text: 'من هو نزار قباني؟', approved_answer: 'شاعر سوري' }
  ];

  // Updating question 10 without changing question text or answer
  const res1 = detectDuplicateOrNearDuplicate(
    { id: 10, question_text: 'ما هي عاصمة سوريا؟', approved_answer: 'دمشق' },
    existingList,
    { excludeId: 10 }
  );
  assert.equal(res1.isDuplicate, false, 'Must exclude self ID from conflict check');

  // Updating question 10 to near-duplicate of question 20 with same answer
  const res2 = detectDuplicateOrNearDuplicate(
    { id: 10, question_text: 'من هو نزار قبانى؟', approved_answer: 'شاعر سوري' },
    existingList,
    { excludeId: 10 }
  );
  assert.equal(res2.isDuplicate, true);
  assert.equal(res2.matchedQuestion.id, 20);
});




