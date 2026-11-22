/**
 * Supabase Edge Function: admin-questions
 * 
 * Secure server-side endpoint for Men Kada trivia question administration.
 * - Authenticates callers via cryptographically verified Clerk JWT against Clerk's public JWKS.
 * - Authorizes operations against a server-side administrator allowlist (ADMIN_USER_IDS).
 * - Executes privileged CRUD and bulk-import operations via Supabase service_role key.
 * - Validates all inputs server-side, enforcing game engine point levels and schema rules.
 */

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { authenticateAdmin, normalizeIssuer } from "./auth.ts";
import {
  parseCorsAllowedOrigins,
  isOriginAllowed,
  buildCorsHeaders,
  isExplicitDevEnvironment,
} from "./cors.ts";
import { normalizeArabicText, isUniqueViolation, detectDuplicateOrNearDuplicate, ExistingQuestionItem } from "./dedup.ts";

export {
  normalizeIssuer,
  parseCorsAllowedOrigins,
  isOriginAllowed,
  buildCorsHeaders,
  normalizeArabicText,
  isUniqueViolation,
  isExplicitDevEnvironment,
  detectDuplicateOrNearDuplicate,
};

const ALLOWED_POINTS = Object.freeze([200, 400, 600, 800]);
const MAX_BULK_IMPORT_LIMIT = 200;

/**
 * Authoritative list of recognized category IDs.
 * MUST stay synchronized with frontend/src/data/categories.js ALL_CATEGORIES.
 */
export const VALID_CATEGORIES = Object.freeze([
  // Active playable categories
  "مشاهير وشخصيات سورية",
  "أمثال ومصطلحات محكية",
  "دراما وتلفزيون سوري",
  "جغرافيا ومعالم وآثار",
  "مطبخ ونَفَس أكل",
  "سبيستون وجيل الطيبين",
  // Upcoming catalog categories
  "كأس سوريا ورياضة زمان",
  "قدود وموشحات حلبية",
  "حارات دمشق وعمارة زمان",
  "سينما ومسرح سوري",
  "عادات وتقاليد وضيافة",
  "بادية وسهل وجبل",
  "الثورة السورية",
]);





export const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2MB

export const QUESTION_FIELD_LIMITS = Object.freeze({
  QUESTION_TEXT_MAX: 500,
  APPROVED_ANSWER_MAX: 300,
  HINT_MAX: 300,
  AI_HINT_MAX: 300,
  MEDIA_URL_MAX: 1000,
});

/**
 * Validates that a media URL is secure and safe for rendering in <img>, <audio>, or <video>.
 * - Rejects dangerous pseudo-protocols: javascript:, data:, vbscript:, file:, blob:.
 * - Rejects protocol-relative URLs (//example.com).
 * - Allows local root-relative paths (/images/...), strictly forbidding path traversal (..) and backslashes.
 * - Allows absolute URLs ONLY with https: protocol.
 */
export function isValidSecureMediaUrl(str: string): boolean {
  if (typeof str !== "string") return false;
  const trimmed = str.trim();
  if (!trimmed || trimmed.length > QUESTION_FIELD_LIMITS.MEDIA_URL_MAX) return false;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:") ||
    lower.startsWith("blob:")
  ) {
    return false;
  }

  if (trimmed.startsWith("//")) {
    return false;
  }

  // Safe root-relative path
  if (trimmed.startsWith("/")) {
    if (trimmed.includes("..") || trimmed.includes("\\")) {
      return false;
    }
    return /^\/[a-zA-Z0-9_\-./%?&=#+@]+$/.test(trimmed);
  }

  try {
    const url = new URL(trimmed);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Strips non-printable ASCII control characters.
 */
function stripControlChars(str: string): string {
  return str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
}

/**
 * Safely parses the request body, strictly enforcing maximum payload byte size on the server.
 */
export async function parseJsonRequestBody(
  req: Request
): Promise<{ ok: true; data: any } | { ok: false; status: number; error: string }> {
  const contentLength = req.headers.get("content-length");
  if (contentLength) {
    const parsedLen = parseInt(contentLength, 10);
    if (!isNaN(parsedLen) && parsedLen > MAX_PAYLOAD_BYTES) {
      return { ok: false, status: 413, error: "حجم الطلب كبير جداً (الحد الأقصى 2 ميجابايت)." };
    }
  }

  const rawText = await req.text().catch(() => null);
  if (!rawText || rawText.trim() === "") {
    return { ok: false, status: 400, error: "جسم الطلب (Request body) فارغ أو غير صالح." };
  }

  const byteLength = new TextEncoder().encode(rawText).length;
  if (byteLength > MAX_PAYLOAD_BYTES) {
    return { ok: false, status: 413, error: "حجم الطلب كبير جداً (الحد الأقصى 2 ميجابايت)." };
  }

  try {
    const data = JSON.parse(rawText);
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, error: "صيغة الطلب غير صالحة. يجب أن يكون JSON سليم." };
  }
}

/**
 * Validates a single question object against schema rules and authoritative categories.
 */
export function validateQuestionInput(input: any): { valid: boolean; error?: string; sanitized?: any } {
  if (!input || typeof input !== "object") {
    return { valid: false, error: "Invalid request payload. Must be a JSON object." };
  }

  const category = typeof input.category === "string" ? stripControlChars(input.category) : "";
  const points = Number(input.points);
  const question_text = stripControlChars(typeof input.question_text === "string" 
    ? input.question_text 
    : (typeof input.question === "string" ? input.question : ""));
  const approved_answer = stripControlChars(typeof input.approved_answer === "string" 
    ? input.approved_answer 
    : (typeof input.answer === "string" ? input.answer : ""));
  const hint = stripControlChars(typeof input.hint === "string" ? input.hint : "");
  const ai_hint = stripControlChars(typeof input.ai_hint === "string" ? input.ai_hint : "");

  if (!category) return { valid: false, error: "حقل الفئة (category) مطلوب." };
  if (!VALID_CATEGORIES.includes(category)) {
    return { valid: false, error: `الفئة "${category}" غير معروفة في قائمة فئات اللعبة المعتمدة.` };
  }
  if (!question_text) return { valid: false, error: "حقل نص السؤال (question_text) مطلوب." };
  if (question_text.length > QUESTION_FIELD_LIMITS.QUESTION_TEXT_MAX) {
    return { valid: false, error: `نص السؤال طويل جداً (الحد الأقصى ${QUESTION_FIELD_LIMITS.QUESTION_TEXT_MAX} حرف).` };
  }
  if (!approved_answer) return { valid: false, error: "حقل الإجابة المعتمدة (approved_answer) مطلوب." };
  if (approved_answer.length > QUESTION_FIELD_LIMITS.APPROVED_ANSWER_MAX) {
    return { valid: false, error: `الإجابة المعتمدة طويلة جداً (الحد الأقصى ${QUESTION_FIELD_LIMITS.APPROVED_ANSWER_MAX} حرف).` };
  }
  if (hint.length > QUESTION_FIELD_LIMITS.HINT_MAX) {
    return { valid: false, error: `التلميح طويل جداً (الحد الأقصى ${QUESTION_FIELD_LIMITS.HINT_MAX} حرف).` };
  }
  if (ai_hint.length > QUESTION_FIELD_LIMITS.AI_HINT_MAX) {
    return { valid: false, error: `تلميح الذكاء الاصطناعي طويل جداً (الحد الأقصى ${QUESTION_FIELD_LIMITS.AI_HINT_MAX} حرف).` };
  }
  if (!ALLOWED_POINTS.includes(points)) {
    return { valid: false, error: `قيمة النقاط (${points}) غير صالحة. القيم المسموحة: ${ALLOWED_POINTS.join("، ")}.` };
  }

  // Media Type and Media URL Validation
  const ALLOWED_MEDIA_TYPES = ["none", "image", "audio", "video"];
  let media_type = "none";
  if (input.media_type !== undefined && input.media_type !== null) {
    if (typeof input.media_type !== "string") {
      return { valid: false, error: "نوع الوسائط غير صالح. القيم المسموحة: none, image, audio, video." };
    }
    const normalizedType = input.media_type.trim().toLowerCase();
    if (!ALLOWED_MEDIA_TYPES.includes(normalizedType)) {
      return { valid: false, error: "نوع الوسائط غير صالح. القيم المسموحة: none, image, audio, video." };
    }
    media_type = normalizedType;
  }

  let media_url: string | null = null;
  if (media_type !== "none") {
    const rawUrl = typeof input.media_url === "string" ? input.media_url.trim() : "";
    if (!rawUrl) {
      return { valid: false, error: "رابط الوسائط مطلوب عند اختيار نوع وسائط." };
    }
    if (!isValidSecureMediaUrl(rawUrl)) {
      return { valid: false, error: "رابط الوسائط غير آمن أو غير صالح. يجب أن يبدأ بـ https:// أو مسار محلي آمن، ولا يمكن استخدام بروتوكولات خطرة مثل javascript: أو data:." };
    }
    media_url = rawUrl;
  } else {
    media_url = null;
  }

  return {
    valid: true,
    sanitized: {
      category,
      points,
      question_text,
      approved_answer,
      hint,
      ai_hint,
      media_type,
      media_url,
    },
  };
}

export interface PaginationParams {
  limit: number;
  offset: number;
  page?: number;
}

/**
 * Validates and sanitizes server-side pagination query parameters.
 * Defaults limit to 50, enforces a maximum ceiling of 200, and rejects negative values.
 */
export function parsePaginationParams(
  url: URL
): { valid: true; params: PaginationParams } | { valid: false; error: string } {
  const DEFAULT_LIMIT = 50;
  const MAX_LIMIT = 200;

  const limitRaw = url.searchParams.get("limit") || url.searchParams.get("pageSize");
  const offsetRaw = url.searchParams.get("offset");
  const pageRaw = url.searchParams.get("page");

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

export interface SortParams {
  sortBy: "points" | "created_at" | "id";
  order: "asc" | "desc";
}

/**
 * Validates and sanitizes server-side sorting query parameters.
 * Defaults sort_by to 'created_at' and order to 'desc'.
 * Allows 'points', 'created_at', or 'id' for sort_by, and 'asc' or 'desc' for order.
 * Rejects invalid sort_by or order values with an error message.
 */
export function parseSortParams(
  url: URL
): { valid: true; params: SortParams } | { valid: false; error: string } {
  const sortByRaw = url.searchParams.get("sort_by") || url.searchParams.get("sortBy");
  const orderRaw = url.searchParams.get("order");

  let sortBy: "points" | "created_at" | "id" = "created_at";
  if (sortByRaw !== null && sortByRaw !== "") {
    const normalizedSortBy = sortByRaw.toLowerCase().trim();
    if (normalizedSortBy === "points" || normalizedSortBy === "created_at" || normalizedSortBy === "id") {
      sortBy = normalizedSortBy;
    } else {
      return { valid: false, error: "معامل sort_by غير صالح. القيم المسموحة: 'points' أو 'created_at' أو 'id'." };
    }
  }

  let order: "asc" | "desc" = "desc";
  if (orderRaw !== null && orderRaw !== "") {
    const normalizedOrder = orderRaw.toLowerCase().trim();
    if (normalizedOrder === "asc" || normalizedOrder === "desc") {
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

export const DEDUP_FETCH_PAGE_SIZE = 1000;

export interface FetchQuestionsForDedupOptions {
  excludeId?: number | null;
  pageSize?: number;
}

/**
 * Sequentially fetches all questions for duplicate checking across pages.
 * Overcomes PostgREST's default max-rows (1000) result ceiling.
 * Fails closed immediately on any database query error.
 */
export async function fetchAllQuestionsForDuplicateCheck(
  supabase: SupabaseClient | { from: (...args: any[]) => any },
  options?: FetchQuestionsForDedupOptions
): Promise<{
  data: ExistingQuestionItem[] | null;
  error: any;
}> {
  const pageSize = options?.pageSize && options.pageSize > 0 ? options.pageSize : DEDUP_FETCH_PAGE_SIZE;
  const allQuestions: ExistingQuestionItem[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from("questions")
      .select("id, question_text, approved_answer");

    if (options?.excludeId !== undefined && options?.excludeId !== null) {
      if (typeof query.neq === "function") {
        query = query.neq("id", options.excludeId);
      }
    }

    if (typeof query.order === "function") {
      query = query.order("id", { ascending: true });
    }

    if (typeof query.range === "function") {
      query = query.range(from, from + pageSize - 1);
    }

    const { data, error } = await query;

    if (error) {
      return { data: null, error };
    }

    if (!data || data.length === 0) {
      break;
    }

    allQuestions.push(...(data as ExistingQuestionItem[]));

    if (typeof query.range !== "function" || data.length < pageSize) {
      break;
    }

    from += pageSize;
  }

  return { data: allQuestions, error: null };
}

export interface HandlerOptions {
  env?: Record<string, string>;
  authOptions?: Parameters<typeof authenticateAdmin>[1];
  supabaseClient?: SupabaseClient | { from: (...args: any[]) => any };
  dedupPageSize?: number;
}

export async function handleAdminQuestions(
  req: Request,
  options?: HandlerOptions
): Promise<Response> {
  const getEnv = (key: string): string => {
    if (options?.env) return options.env[key] || "";
    try {
      // @ts-ignore Deno global
      return typeof Deno !== "undefined" && Deno.env ? Deno.env.get(key) || "" : "";
    } catch {
      return "";
    }
  };

  const originHeader = req.headers.get("Origin");
  const envMode = (getEnv("ENVIRONMENT") || getEnv("DENO_ENV") || "").toLowerCase().trim();
  const isDev = isExplicitDevEnvironment(envMode);
  const corsConfigRaw = getEnv("CORS_ALLOWED_ORIGINS");
  const corsParsed = parseCorsAllowedOrigins(corsConfigRaw, {
    disallowLocalhost: !isDev,
  });

  const originAllowed = corsParsed.valid && isOriginAllowed(originHeader, corsParsed.origins);
  const corsHeaders = buildCorsHeaders(originHeader, originAllowed);

  function jsonResponse(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  }

  function errorResponse(message: string, status = 400, details?: unknown) {
    return jsonResponse({ success: false, error: message, details }, status);
  }

  // 1. Handle CORS preflight (OPTIONS)
  if (req.method === "OPTIONS") {
    // If request has an unallowed origin, or CORS config is missing/invalid:
    if (!originAllowed) {
      return new Response(JSON.stringify({ success: false, error: "CORS origin denied" }), {
        status: 403,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
        },
      });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // If a browser request sends an unallowed Origin header, block with 403
  if (originHeader && !originAllowed) {
    return errorResponse("CORS origin denied", 403);
  }

  // 2. Strict Authentication & Authorization Guard
  const auth = await authenticateAdmin(req, {
    ...options?.authOptions,
    env: options?.authOptions?.env || options?.env,
  });
  if (!auth.authorized) {
    return errorResponse(auth.error || "Unauthorized", auth.status || 401);
  }

  // 3. Initialize Privileged Database Client (service_role)
  let supabase: SupabaseClient | { from: (...args: any[]) => any };
  if (options?.supabaseClient) {
    supabase = options.supabaseClient;
  } else {
    const supabaseUrl = getEnv("SUPABASE_URL");
    const serviceRoleKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.");
      return errorResponse("Database configuration error on the server.", 500);
    }

    supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  const url = new URL(req.url);
  const pathname = url.pathname.replace(/\/$/, "");
  const pathParts = pathname.split("/").filter(Boolean);
  // Last segment might be the question ID or 'import'
  const lastSegment = pathParts[pathParts.length - 1] || "";
  const isImportRoute = lastSegment === "import" || url.searchParams.get("action") === "import";
  const idFromParam = parseInt(url.searchParams.get("id") || lastSegment, 10);
  const questionId = !isNaN(idFromParam) && idFromParam > 0 ? idFromParam : null;



  try {
    // =========================================================================
    // GET: List questions with optional search and filters, plus pagination
    // =========================================================================
    if (req.method === "GET") {
      const action = url.searchParams.get("action");
      if (action === "summary" || url.searchParams.get("summary") === "true") {
        const { data, error } = await supabase
          .from("questions")
          .select("id, category, points");
        if (error) {
          console.error("Error fetching questions summary from DB:", error.message);
          return errorResponse("تعذر جلب ملخص بنك الأسئلة من قاعدة البيانات.", 400);
        }
        return jsonResponse({ success: true, summary: data || [] });
      }

      const paginationResult = parsePaginationParams(url);
      if (!paginationResult.valid) {
        return errorResponse(paginationResult.error, 400);
      }
      const { limit, offset, page } = paginationResult.params;

      const sortResult = parseSortParams(url);
      if (!sortResult.valid) {
        return errorResponse(sortResult.error, 400);
      }
      const { sortBy, order } = sortResult.params;

      let query = supabase
        .from("questions")
        .select("*", { count: "exact" });

      if (sortBy === "points") {
        query = query
          .order("points", { ascending: order === "asc" })
          .order("id", { ascending: true });
      } else {
        // Safe sorting for date/newest (created_at or id):
        // Orders by id descending to yield newest questions first, avoiding
        // "column questions.created_at does not exist" on databases lacking created_at column.
        query = query.order("id", { ascending: order === "asc" });
      }

      const categoryFilter = url.searchParams.get("category");
      if (categoryFilter && categoryFilter !== "all") {
        query = query.eq("category", categoryFilter);
      }

      const pointsFilter = url.searchParams.get("points");
      if (pointsFilter && pointsFilter !== "all") {
        const pts = parseInt(pointsFilter, 10);
        if (!isNaN(pts)) query = query.eq("points", pts);
      }

      const searchRaw = url.searchParams.get("search");
      if (searchRaw) {
        const search = searchRaw.trim();
        if (search.length > 100) {
          return errorResponse("نص البحث طويل جداً (الحد الأقصى 100 حرف).", 400);
        }
        if (search.length > 0) {
          // Strip ASCII control characters:
          const sanitized = search.replace(/[\x00-\x1F\x7F]/g, "");
          // In PostgREST .or() filter grammar, double-quote operand to safely wrap commas/parentheses
          const escaped = sanitized.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
          query = query.or(`question_text.ilike."%${escaped}%",approved_answer.ilike."%${escaped}%"`);
        }
      }

      // Enforce server range pagination
      query = query.range(offset, offset + limit - 1);

      const { data, count, error } = await query;
      if (error) {
        console.error("Error fetching questions from DB:", error.message);
        return errorResponse("معيار البحث غير صالح أو تعذر جلب قائمة الأسئلة من قاعدة البيانات.", 400);
      }

      const total = count ?? (data ? data.length : 0);
      const totalPages = Math.max(1, Math.ceil(total / limit));

      return jsonResponse({
        success: true,
        questions: data || [],
        total,
        sort: { sortBy, order },
        pagination: {
          total,
          limit,
          offset,
          page: page || Math.floor(offset / limit) + 1,
          totalPages,
          count: data ? data.length : 0,
        },
      });
    }

    // =========================================================================
    // POST: Bulk Import or Single Question Creation
    // =========================================================================
    if (req.method === "POST") {
      const parsedBody = await parseJsonRequestBody(req);
      if (!parsedBody.ok) return errorResponse(parsedBody.error, parsedBody.status);
      const body = parsedBody.data;

      // Branch A: Bulk Import
      if (isImportRoute || Array.isArray(body.questions)) {
        const rawBatch = Array.isArray(body.questions) ? body.questions : (Array.isArray(body) ? body : []);
        if (rawBatch.length === 0) {
          return errorResponse("دفعة الاستيراد فارغة ولا تحتوي على أسئلة.", 400);
        }
        if (rawBatch.length > MAX_BULK_IMPORT_LIMIT) {
          return errorResponse(`تجاوز عدد الأسئلة الحد الأقصى للدفعة (${MAX_BULK_IMPORT_LIMIT} سؤالاً). تم إرسال ${rawBatch.length}.`, 400);
        }

        const sanitizedBatch = [];
        const batchErrors = [];
        const rowNumbers: number[] = [];

        for (let i = 0; i < rawBatch.length; i++) {
          const item = rawBatch[i];
          const rowNum = typeof item?.rowNumber === "number"
            ? item.rowNumber
            : typeof item?.row_number === "number"
            ? item.row_number
            : (i + 1);
          rowNumbers.push(rowNum);

          const val = validateQuestionInput(item);
          if (!val.valid) {
            batchErrors.push({ rowNumber: rowNum, error: val.error });
          } else {
            sanitizedBatch.push(val.sanitized);
          }
        }

        // Strict Atomicity rule: If ANY row is invalid, abort entire request!
        if (batchErrors.length > 0) {
          return errorResponse(
            `فشل التحقق من صحة الدفعة: يوجد ${batchErrors.length} سطر غير صالح. تم إلغاء عملية الاستيراد بالكامل دون حفظ أي بيانات.`,
            400,
            batchErrors
          );
        }

        // Pre-fetch all existing DB questions paginated to prevent PostgREST default max-rows truncation
        const { data: existingDbQuestions, error: checkError } = await fetchAllQuestionsForDuplicateCheck(supabase, {
          pageSize: options?.dedupPageSize,
        });

        if (checkError) {
          console.error("Error querying existing questions for bulk duplicate check:", checkError.message);
          return errorResponse("تعذر التحقق من تكرار الأسئلة بسبب خطأ في قاعدة البيانات.", 500);
        }

        const dbQuestionsList = existingDbQuestions || [];
        const acceptedBatchQuestions: Array<ExistingQuestionItem & { rowNumber: number }> = [];
        const batchDuplicateErrors: Array<{
          rowNumber: number;
          firstRow?: number;
          matchType?: string;
          error: string;
          matchedQuestion?: {
            rowNumber?: number;
            question_text: string;
            approved_answer?: string;
          };
        }> = [];
        const dbDuplicateErrors: Array<{
          rowNumber: number;
          matchType?: string;
          error: string;
          matchedQuestion?: {
            id?: number;
            question_text: string;
            approved_answer?: string;
          };
        }> = [];

        for (let i = 0; i < sanitizedBatch.length; i++) {
          const item = sanitizedBatch[i];
          const rowNum = rowNumbers[i];
          const candidate = {
            question_text: item.question_text,
            approved_answer: item.approved_answer,
          };

          // Step 1: Intra-batch check against previously accepted questions in the CSV batch
          const intraCheck = detectDuplicateOrNearDuplicate(candidate, acceptedBatchQuestions);
          if (intraCheck.isDuplicate) {
            const firstRow = (intraCheck.matchedQuestion as any)?.rowNumber || intraCheck.matchedQuestion?.id;
            const firstText = intraCheck.matchedQuestion?.question_text || "";
            const firstAnswer = intraCheck.matchedQuestion?.approved_answer || "";
            batchDuplicateErrors.push({
              rowNumber: rowNum,
              firstRow: typeof firstRow === "number" ? firstRow : undefined,
              matchType: intraCheck.matchType,
              error: intraCheck.matchType === "exact_question"
                ? `سؤال مكرر داخل نفس الدفعة (مطابق للسطر ${firstRow}).`
                : `سؤال شديد الشبه بسؤال آخر في نفس الدفعة لنفس الإجابة (مطابق للسطر ${firstRow}: "${firstText}").`,
              matchedQuestion: {
                rowNumber: typeof firstRow === "number" ? firstRow : undefined,
                question_text: firstText,
                approved_answer: firstAnswer,
              },
            });
            continue;
          }

          // Step 2: Database check against all existing questions
          const dbCheck = detectDuplicateOrNearDuplicate(candidate, dbQuestionsList);
          if (dbCheck.isDuplicate) {
            const matchedId = dbCheck.matchedQuestion?.id;
            const matchedText = dbCheck.matchedQuestion?.question_text || "";
            const matchedAnswer = dbCheck.matchedQuestion?.approved_answer || "";
            dbDuplicateErrors.push({
              rowNumber: rowNum,
              matchType: dbCheck.matchType,
              error: dbCheck.matchType === "exact_question"
                ? (matchedId
                    ? `سؤال موجود مسبقاً في بنك الأسئلة (المعرف: ${matchedId}): "${matchedText}".`
                    : "سؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.")
                : (dbCheck.reason ||
                    `يوجد سؤال شديد الشبه بهذا السؤال لنفس الإجابة مسبقاً في بنك الأسئلة (المعرف: ${matchedId}): "${matchedText}".`),
              matchedQuestion: matchedId ? {
                id: matchedId,
                question_text: matchedText,
                approved_answer: matchedAnswer,
              } : undefined,
            });
            continue;
          }

          // Step 3: Candidate is valid and unique so far; add to accepted list for subsequent batch comparisons
          acceptedBatchQuestions.push({
            id: rowNum,
            question_text: item.question_text,
            approved_answer: item.approved_answer,
            normalized_text: normalizeArabicText(item.question_text),
            rowNumber: rowNum,
          });
        }

        if (batchDuplicateErrors.length > 0) {
          return errorResponse(
            `فشل استيراد الدفعة: يوجد ${batchDuplicateErrors.length} سؤال مكرر داخل الدفعة نفسها. تم إلغاء العملية بالكامل دون حفظ أي بيانات.`,
            400,
            batchDuplicateErrors
          );
        }

        if (dbDuplicateErrors.length > 0) {
          return errorResponse(
            `فشل استيراد الدفعة: يوجد ${dbDuplicateErrors.length} سؤال مكرر وموجود مسبقاً في بنك الأسئلة. تم إلغاء العملية بالكامل للحفاظ على الذرية دون حفظ أي بيانات.`,
            409,
            dbDuplicateErrors
          );
        }

        // Attach canonical normalized_text to each question in the batch
        const rowsToInsert = sanitizedBatch.map((q) => ({
          ...q,
          normalized_text: normalizeArabicText(q.question_text),
        }));

        // Execute bulk insert in single PostgreSQL statement
        const { data, error } = await supabase.from("questions").insert(rowsToInsert).select();
        if (error) {
          console.error("Bulk insert database error:", error.message, (error as any).code);
          if (isUniqueViolation(error)) {
            return errorResponse(
              "فشل استيراد الدفعة: يوجد سؤال واحد أو أكثر مكرر وموجود مسبقاً في بنك الأسئلة. تم إلغاء العملية بالكامل للحفاظ على الذرية.",
              409
            );
          }
          return errorResponse("حدث خطأ بقاعدة البيانات أثناء حفظ الدفعة.", 500);
        }

        return jsonResponse({
          success: true,
          message: `تم استيراد ${data?.length || sanitizedBatch.length} سؤالاً بنجاح وحفظها في قاعدة البيانات.`,
          importedCount: data?.length || sanitizedBatch.length,
          questions: data || [],
        }, 201);
      }

      // Branch B: Single Question Creation
      const val = validateQuestionInput(body);
      if (!val.valid) return errorResponse(val.error || "بيانات السؤال غير مكتملة.", 400);

      // Duplicate Check: Server-side check against all existing questions in database (paginated)
      const normalizedTarget = normalizeArabicText(val.sanitized.question_text);

      const { data: existingQuestions, error: checkError } = await fetchAllQuestionsForDuplicateCheck(supabase, {
        pageSize: options?.dedupPageSize,
      });

      if (checkError) {
        console.error("Error querying existing questions for duplicate check:", checkError.message);
        return errorResponse("تعذر التحقق من تكرار السؤال بسبب خطأ في قاعدة البيانات.", 500);
      }

      const dupResult = detectDuplicateOrNearDuplicate(
        {
          question_text: val.sanitized.question_text,
          approved_answer: val.sanitized.approved_answer,
        },
        existingQuestions || []
      );

      if (dupResult.isDuplicate) {
        const errorMsg = dupResult.reason || "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.";
        return errorResponse(errorMsg, 409, {
          matchType: dupResult.matchType,
          matchedQuestion: dupResult.matchedQuestion,
        });
      }

      const payload = {
        ...val.sanitized,
        normalized_text: normalizedTarget,
      };

      const { data, error } = await supabase.from("questions").insert([payload]).select().single();
      if (error) {
        console.error("Insert question error:", error.message, (error as any).code);
        if (isUniqueViolation(error)) {
          return errorResponse("هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.", 409);
        }
        return errorResponse("فشل إدخال السؤال في قاعدة البيانات.", 500);
      }

      return jsonResponse({ success: true, message: "تمت إضافة السؤال بنجاح.", question: data }, 201);
    }

    // =========================================================================
    // PUT: Update an existing question by ID
    // =========================================================================
    if (req.method === "PUT") {
      const parsedBody = await parseJsonRequestBody(req);
      if (!parsedBody.ok) return errorResponse(parsedBody.error, parsedBody.status);
      const body = parsedBody.data;

      const targetId = questionId || parseInt(String(body.id), 10);
      if (!targetId || isNaN(targetId)) {
        return errorResponse("معرّف السؤال (Question ID) مفقود أو غير صالح للتعديل.", 400);
      }

      const val = validateQuestionInput(body);
      if (!val.valid) return errorResponse(val.error || "بيانات التعديل غير صالحة.", 400);

      const normalizedTarget = normalizeArabicText(val.sanitized.question_text);

      // Pre-check for duplicate or near-duplicate if text matches an existing question (excluding self ID across all pages!)
      const { data: existingQuestions, error: checkError } = await fetchAllQuestionsForDuplicateCheck(supabase, {
        excludeId: targetId,
        pageSize: options?.dedupPageSize,
      });

      if (checkError) {
        console.error("Error querying existing questions for update duplicate check:", checkError.message);
        return errorResponse("تعذر التحقق من تكرار السؤال بسبب خطأ في قاعدة البيانات.", 500);
      }

      const dupResult = detectDuplicateOrNearDuplicate(
        {
          id: targetId,
          question_text: val.sanitized.question_text,
          approved_answer: val.sanitized.approved_answer,
        },
        existingQuestions || [],
        { excludeId: targetId }
      );

      if (dupResult.isDuplicate) {
        const errorMsg = dupResult.matchType === "exact_question"
          ? "لا يمكن تعديل السؤال لأن النص الجديد مكرر وموجود مسبقاً في بنك الأسئلة."
          : (dupResult.reason || "لا يمكن تعديل السؤال لأن النص الجديد مكرر وموجود مسبقاً في بنك الأسئلة.");
        return errorResponse(errorMsg, 409, {
          matchType: dupResult.matchType,
          matchedQuestion: dupResult.matchedQuestion,
        });
      }

      const updatePayload = {
        ...val.sanitized,
        normalized_text: normalizedTarget,
      };

      const { data, error } = await supabase
        .from("questions")
        .update(updatePayload)
        .eq("id", targetId)
        .select()
        .single();

      if (error) {
        console.error("Update question error:", error.message, (error as any).code);
        if (isUniqueViolation(error)) {
          return errorResponse("لا يمكن تعديل السؤال لأن النص الجديد مكرر وموجود مسبقاً في بنك الأسئلة.", 409);
        }
        return errorResponse("فشل تحديث السؤال في قاعدة البيانات.", 500);
      }

      return jsonResponse({ success: true, message: "تم تحديث السؤال بنجاح.", question: data });
    }

    // =========================================================================
    // DELETE: Delete a question by ID
    // =========================================================================
    if (req.method === "DELETE") {
      let targetId = questionId;
      if (!targetId) {
        const parsedBody = await parseJsonRequestBody(req);
        if (parsedBody.ok && parsedBody.data?.id) {
          targetId = parseInt(String(parsedBody.data.id), 10);
        }
      }

      if (!targetId || isNaN(targetId)) {
        return errorResponse("معرّف السؤال (Question ID) مفقود أو غير صالح للحذف.", 400);
      }

      const { error } = await supabase.from("questions").delete().eq("id", targetId);
      if (error) {
        console.error("Delete question error:", error.message);
        return errorResponse("فشل حذف السؤال من قاعدة البيانات.", 500);
      }

      return jsonResponse({ success: true, message: "تم حذف السؤال بنجاح.", deletedId: targetId });
    }

    return errorResponse(`Method ${req.method} not allowed.`, 405);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error";
    console.error("Unhandled Edge Function Exception:", message);
    return errorResponse("حدث خطأ غير متوقع في الخادوم.", 500);
  }
}

// Only start HTTP listener when executed as the main entry point (not when imported in tests)
if (import.meta.main) {
  serve(async (req: Request) => {
    return await handleAdminQuestions(req);
  });
}
