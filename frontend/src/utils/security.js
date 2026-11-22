/**
 * security.js
 * Centralized security sanitization utilities for Men Kada web application.
 * 
 * Provides:
 * - sanitizeSecureMediaUrl: Validates media URLs, enforcing https:// or safe root-relative paths,
 *   strictly blocking javascript:, data:, vbscript:, and path traversal.
 * - sanitizeText: Strips ASCII control characters and enforces length bounds.
 */

/**
 * Validates and sanitizes a media URL for safe rendering in <img>, <audio>, or <video> elements.
 * 
 * Rules:
 * 1. Rejects dangerous pseudo-protocols: javascript:, data:, vbscript:, file:, blob:.
 * 2. Rejects protocol-relative URLs (//example.com).
 * 3. Allows local root-relative paths (/images/...), strictly forbidding path traversal (..) and backslashes.
 * 4. Allows absolute URLs ONLY with https: protocol.
 * 
 * @param {unknown} url The candidate URL
 * @returns {string|null} Sanitized safe URL, or null if invalid/unsafe
 */
export function sanitizeSecureMediaUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  // 1. Explicitly disallow dangerous schemes
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('blob:')
  ) {
    return null;
  }

  // 2. Reject protocol-relative URLs
  if (trimmed.startsWith('//')) {
    return null;
  }

  // 3. Root-relative paths: must start with single '/' and contain no directory traversal
  if (trimmed.startsWith('/')) {
    if (trimmed.includes('..') || trimmed.includes('\\')) {
      return null;
    }
    // Must contain safe URL path characters
    if (!/^\/[a-zA-Z0-9_\-./%?&=#+@]+$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  // 4. Absolute URLs: Must be valid HTTPS
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strips non-printable ASCII control characters and trims input string.
 * 
 * @param {string} str Input string
 * @param {number} [maxLength=500] Maximum allowed character length
 * @returns {string} Sanitized string
 */
export function sanitizeText(str = '', maxLength = 500) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLength);
}
