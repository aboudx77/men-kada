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
    .replace(/[\u064B-\u065F\u0670]/g, "") // remove tashkeel/harakat
    .replace(/[إأآا]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[.,!؟?;:—\-_'"`~()[\]{}]/g, "") // strip punctuation
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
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
