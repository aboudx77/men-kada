/**
 * dedup.ts
 * 
 * Canonical text normalization and PostgreSQL unique constraint violation detection
 * for Men Kada trivia question administration.
 * Zero external dependencies: pure functions usable in both Deno Edge runtime and Node.js testing.
 */

/**
 * Normalizes Arabic text for duplicate comparison (strips diacritics, standardizes hamzas,
 * unifies taa marbuta/haa and alif maqsura/yaa, strips punctuation, normalizes whitespace).
 * 
 * @param str Raw string input
 * @returns Canonical normalized string
 */
export function normalizeArabicText(str: unknown = ""): string {
  if (typeof str !== "string") return "";
  return str
    .replace(/[\u0640]/g, "") // remove tatweel / kashida (ـ)
    .replace(/[\u064B-\u065F\u0670]/g, "") // remove tashkeel/harakat/dagger alif
    .replace(/[\u200B-\u200D\uFEFF]/g, " ") // replace zero-width formatting characters with space
    .replace(/[إأآا]/g, "ا") // standardize alif variants
    .replace(/ة/g, "ه") // taa marbuta -> haa
    .replace(/ى/g, "ي") // alif maqsura -> yaa
    .replace(/[\u06A9]/g, "ك") // Farsi Kaf -> Arabic Kaf
    .replace(/[\u06CC]/g, "ي") // Farsi Yeh -> Arabic Yaa
    .replace(/[.,!؟?;:—\-_'"`~()[\]{}]/g, "") // strip punctuation
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Computes standard Levenshtein distance between two strings.
 * Zero external dependencies, O(min(N, M)) memory footprint.
 */
export function levenshteinDistance(s1: string, s2: string): number {
  if (s1 === s2) return 0;
  if (!s1.length) return s2.length;
  if (!s2.length) return s1.length;

  let str1 = s1;
  let str2 = s2;
  if (str1.length < str2.length) {
    str1 = s2;
    str2 = s1;
  }

  const len1 = str1.length;
  const len2 = str2.length;
  let prevRow = new Array(len2 + 1);
  let currRow = new Array(len2 + 1);

  for (let j = 0; j <= len2; j++) {
    prevRow[j] = j;
  }

  for (let i = 1; i <= len1; i++) {
    currRow[0] = i;
    const char1 = str1[i - 1];
    for (let j = 1; j <= len2; j++) {
      const cost = char1 === str2[j - 1] ? 0 : 1;
      currRow[j] = Math.min(
        currRow[j - 1] + 1,      // insertion
        prevRow[j] + 1,          // deletion
        prevRow[j - 1] + cost    // substitution
      );
    }
    const temp = prevRow;
    prevRow = currRow;
    currRow = temp;
  }

  return prevRow[len2];
}

/**
 * Computes word-level Jaccard similarity coefficient between two strings.
 * Returns a value between 0.0 (no overlapping words) and 1.0 (identical set of words).
 */
export function wordJaccardSimilarity(s1: string, s2: string): number {
  const words1 = s1.split(/\s+/).filter(Boolean);
  const words2 = s2.split(/\s+/).filter(Boolean);

  if (words1.length === 0 && words2.length === 0) return 1.0;
  if (words1.length === 0 || words2.length === 0) return 0.0;

  const set1 = new Set(words1);
  const set2 = new Set(words2);

  let intersection = 0;
  for (const w of set1) {
    if (set2.has(w)) {
      intersection++;
    }
  }

  const union = new Set([...words1, ...words2]).size;
  return union === 0 ? 0.0 : intersection / union;
}

/**
 * Determines whether two trivia answers are equivalent after Arabic normalization.
 * Handles exact matches, whitespace variance, leading "ال" (definite article),
 * and 1-character typos on answers with length >= 5.
 */
export function areAnswersEquivalent(ans1: unknown, ans2: unknown): boolean {
  if (typeof ans1 !== "string" || typeof ans2 !== "string") return false;

  const a1 = normalizeArabicText(ans1);
  const a2 = normalizeArabicText(ans2);

  if (!a1 || !a2) return false;
  if (a1 === a2) return true;

  // Space-collapsed comparison (e.g. "دريد لحام" vs "دريدلحام")
  const noSpace1 = a1.replace(/\s+/g, "");
  const noSpace2 = a2.replace(/\s+/g, "");
  if (noSpace1 && noSpace1 === noSpace2) return true;

  // Definite article "ال" removal on single words (e.g. "شاورما" vs "الشاورما")
  const stripAl = (s: string) => s.replace(/^ال/, "");
  if (stripAl(a1) === stripAl(a2)) return true;

  // Allow distance <= 1 for answers with length >= 5 (e.g. "ياسر العظمة" with 1-char typo)
  if (a1.length >= 5 && a2.length >= 5) {
    const dist = levenshteinDistance(a1, a2);
    if (dist <= 1) return true;
  }

  return false;
}

/**
 * Strips common Arabic question interrogatives and prefixes to extract
 * the semantic core of a trivia question.
 */
export function extractQuestionCore(normalizedStr: string): string {
  if (!normalizedStr) return "";
  let core = normalizedStr;

  const prefixes = [
    /^(ما\s+هو\s+اسم|ما\s+هي\s+اسماء|ما\s+هو|ما\s+هي|من\s+هو|من\s+هي|ما\s+اسم|ماذا\s+يسمى|ماذا\s+تسمى|ماذا\s+يطلق\s+على)\s+/,
    /^(اين\s+يقع|اين\s+تقع|اين\s+يوجد|اين\s+توجد|اين\s+ولد|اين\s+مات|اين\s+توفي|اين)\s+/,
    /^(في\s+اي\s+عام|في\s+اي\s+سنه|في\s+اي\s+مدينه|في\s+اي\s+محافظه|في\s+اي\s+بلد)\s+/,
    /^(كم\s+عدد|كم\s+تبلغ|كم\s+يبلغ|متى\s+ولد|متى\s+توفي|متى\s+تاسس|متى\s+تاسست|متى\s+حدث)\s+/,
    /^(ماهو|ماهي|منهو|منهي)\s+/
  ];

  for (const p of prefixes) {
    if (p.test(core)) {
      core = core.replace(p, "").trim();
      break;
    }
  }

  return core;
}

/**
 * Evaluates whether two normalized question strings are near-duplicates.
 * Assumes answers have already been verified as equivalent.
 */
export function isNearDuplicateQuestion(
  normQ1: string,
  normQ2: string
): { isNear: boolean; reason?: string; confidence: number } {
  if (!normQ1 || !normQ2) {
    return { isNear: false, confidence: 0 };
  }

  if (normQ1 === normQ2) {
    return { isNear: true, reason: "تطابق تام في نص السؤال", confidence: 1.0 };
  }

  const len1 = normQ1.length;
  const len2 = normQ2.length;
  const minLen = Math.min(len1, len2);
  const maxLen = Math.max(len1, len2);

  // 1. Semantic Question Core Match (after stripping interrogative formula)
  const core1 = extractQuestionCore(normQ1);
  const core2 = extractQuestionCore(normQ2);
  if (core1 && core2 && core1.length >= 6 && core1 === core2) {
    return {
      isNear: true,
      reason: `تطابق في جوهر السؤال بعد تجريد صيغة الاستفهام ("${core1}")`,
      confidence: 0.95
    };
  }

  // 2. Levenshtein Distance Evaluation
  const dist = levenshteinDistance(normQ1, normQ2);

  // 2a. Difference of 1 character (single character insertion, deletion, replacement, or missing/extra space)
  if (dist === 1 && minLen >= 6) {
    return {
      isNear: true,
      reason: "اختلاف بحرف واحد فقط أو فراغ مع تطابق الإجابة",
      confidence: 0.98
    };
  }

  // 2b. Difference of 2 characters for questions of length >= 12
  if (dist === 2 && minLen >= 12) {
    return {
      isNear: true,
      reason: "تشابه شديد بفارق حرفين أو خطأ إملائي مع تطابق الإجابة",
      confidence: 0.92
    };
  }

  // 2c. Character edit ratio >= 85% for questions of length >= 15
  const charSim = 1 - dist / maxLen;
  if (charSim >= 0.85 && minLen >= 15) {
    return {
      isNear: true,
      reason: `نسبة تشابه نصي عالية جداً (${Math.round(charSim * 100)}%) مع تطابق الإجابة`,
      confidence: Number(charSim.toFixed(2))
    };
  }

  // 3. Word Token Jaccard Overlap Check (>= 75% word overlap when both >= 3 words)
  const jaccard = wordJaccardSimilarity(normQ1, normQ2);
  const words1 = normQ1.split(/\s+/).filter(Boolean);
  const words2 = normQ2.split(/\s+/).filter(Boolean);
  if (jaccard >= 0.75 && words1.length >= 3 && words2.length >= 3) {
    return {
      isNear: true,
      reason: `تطابق بنسبة ${Math.round(jaccard * 100)}% من الكلمات مع تطابق الإجابة`,
      confidence: Number(jaccard.toFixed(2))
    };
  }

  return { isNear: false, confidence: 0 };
}

export interface DuplicateCandidate {
  id?: number;
  question_text: string;
  approved_answer?: string;
}

export interface ExistingQuestionItem {
  id: number;
  question_text: string;
  approved_answer?: string;
  question?: string;
  answer?: string;
  normalized_text?: string;
}

export interface DuplicateDetectionOptions {
  excludeId?: number | null;
}

export interface DuplicateDetectionResult {
  isDuplicate: boolean;
  matchType: "none" | "exact_question" | "near_duplicate_same_answer";
  confidence: number;
  reason?: string;
  matchedQuestion?: {
    id: number;
    question_text: string;
    approved_answer: string;
  };
}

/**
 * Centralized duplicate detection algorithm.
 * Evaluates candidate question against a list of existing questions.
 * 
 * - Tier 1: Checks for exact question text duplicate (preserves DB unique constraint).
 * - Tier 2: If answers match, evaluates near-duplicate similarity (1-char difference, typo, core match).
 * - Distinguishes legitimate different questions sharing the same answer (returns isDuplicate: false).
 * - Honors excludeId for updates to prevent false self-conflict.
 */
export function detectDuplicateOrNearDuplicate(
  candidate: DuplicateCandidate,
  existingList: ExistingQuestionItem[],
  options?: DuplicateDetectionOptions
): DuplicateDetectionResult {
  if (!candidate || !Array.isArray(existingList)) {
    return { isDuplicate: false, matchType: "none", confidence: 0 };
  }

  const excludeId = options?.excludeId ? Number(options.excludeId) : null;
  const candidateNormQ = normalizeArabicText(candidate.question_text || "");
  const candidateAns = candidate.approved_answer || "";

  if (!candidateNormQ) {
    return { isDuplicate: false, matchType: "none", confidence: 0 };
  }

  // Pass 1: Strict Exact Question Check (Tier 1 - database uniqueness invariant)
  for (const item of existingList) {
    if (!item) continue;
    const itemId = Number(item.id);
    if (excludeId !== null && itemId === excludeId) continue;

    const itemQ = item.question_text || item.question || "";
    const itemNormQ = item.normalized_text || normalizeArabicText(itemQ);

    if (itemNormQ === candidateNormQ) {
      return {
        isDuplicate: true,
        matchType: "exact_question",
        confidence: 1.0,
        reason: "هذا السؤال موجود مسبقاً في بنك الأسئلة ولا يمكن تكراره.",
        matchedQuestion: {
          id: itemId,
          question_text: itemQ,
          approved_answer: item.approved_answer || item.answer || "",
        },
      };
    }
  }

  // Pass 2: Near-Duplicate Check with Corroborating Answer (Tier 2)
  if (candidateAns) {
    for (const item of existingList) {
      if (!item) continue;
      const itemId = Number(item.id);
      if (excludeId !== null && itemId === excludeId) continue;

      const itemAns = item.approved_answer || item.answer || "";
      if (!itemAns) continue;

      // Only evaluate question similarity if answers are equivalent
      if (!areAnswersEquivalent(candidateAns, itemAns)) {
        continue;
      }

      const itemQ = item.question_text || item.question || "";
      const itemNormQ = item.normalized_text || normalizeArabicText(itemQ);

      const simCheck = isNearDuplicateQuestion(candidateNormQ, itemNormQ);
      if (simCheck.isNear) {
        return {
          isDuplicate: true,
          matchType: "near_duplicate_same_answer",
          confidence: simCheck.confidence,
          reason: `يوجد سؤال شديد الشبه بهذا السؤال لنفس الإجابة مسبقاً في بنك الأسئلة (المعرف: ${itemId}): "${itemQ}". السبب: ${simCheck.reason}`,
          matchedQuestion: {
            id: itemId,
            question_text: itemQ,
            approved_answer: itemAns,
          },
        };
      }
    }
  }

  return { isDuplicate: false, matchType: "none", confidence: 0 };
}

/**
 * Detects whether a database error is specifically a unique constraint violation
 * on the normalized question text (uq_questions_normalized_text / idx_questions_normalized_text).
 * 
 * Distinguishes duplicate question conflicts (mapped to 409) from:
 * 1. Unrelated unique constraint violations (e.g. questions_pkey on id -> 500).
 * 2. Foreign key, check, or not-null violations (23503, 23514, 23502 -> 500).
 * 3. General database, syntax, or network failures (08006, 42P01 -> 500).
 */
export function isUniqueViolation(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = typeof error.message === "string" ? error.message.toLowerCase() : "";
  const details = typeof error.details === "string" ? error.details.toLowerCase() : "";

  // 1. Must be a PostgreSQL 23505 unique constraint violation
  const is23505 =
    code === "23505" ||
    msg.includes("23505") ||
    msg.includes("duplicate key") ||
    msg.includes("unique constraint") ||
    details.includes("already exists");

  if (!is23505) return false;

  // 2. Must specifically concern the normalized question constraint/index or column
  const matchesNormalizedText =
    msg.includes("uq_questions_normalized_text") ||
    msg.includes("idx_questions_normalized_text") ||
    msg.includes("normalized_text") ||
    details.includes("normalized_text");

  return matchesNormalizedText;
}
