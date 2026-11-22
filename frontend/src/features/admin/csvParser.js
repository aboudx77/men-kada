/**
 * csvParser.js
 * Zero-dependency robust CSV parser and validator tailored for Syrian culture trivia questions.
 * Handles UTF-8 BOM, Arabic character normalization, quoted strings, escaped quotes,
 * multiline cells, required header mapping, duplicate detection, and category/tier validation.
 */

import { ALL_CATEGORIES } from '../../data/categories.js';

export const MAX_IMPORT_BATCH_SIZE = 200;
export const ALLOWED_POINT_VALUES = Object.freeze([200, 400, 600, 800]);

// Known recognized category IDs
export const VALID_CATEGORY_IDS = Object.freeze(ALL_CATEGORIES.map(c => c.id));

/**
 * Normalizes Arabic text for duplicate comparison (strips diacritics, standardizes hamzas).
 * @param {string} str
 * @returns {string}
 */
export function normalizeArabicText(str = '') {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u0640]/g, '') // remove tatweel / kashida (ـ)
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel/harakat/dagger alif
    .replace(/[\u200B-\u200D\uFEFF]/g, ' ') // replace zero-width formatting characters with space
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u06A9]/g, 'ك') // Farsi Kaf -> Arabic Kaf
    .replace(/[\u06CC]/g, 'ي') // Farsi Yeh -> Arabic Yaa
    .replace(/[.,!؟?;:—\-_'"`~()[\]{}]/g, '') // strip punctuation
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Sanitizes a CSV cell value to neutralize spreadsheet formula injection (DDE / CSV Injection).
 * Prefixes cells beginning with =, +, -, @, \t, or \r with a single quote (')
 * so spreadsheet applications treat them strictly as plain text.
 * 
 * @param {unknown} val
 * @returns {string}
 */
export function sanitizeCSVCellForExport(val = '') {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Strips dangerous formula injection prefix characters from parsed CSV cell content.
 * 
 * @param {string} cell
 * @returns {string}
 */
export function sanitizeParsedCSVCell(cell = '') {
  if (typeof cell !== 'string') return '';
  const trimmed = cell.trim();
  if (/^[=+\t\r@]/.test(trimmed)) {
    return trimmed.replace(/^[=+\t\r@]+/, '').trim();
  }
  return trimmed;
}

/**
 * Parses raw CSV string into a 2D array of strings.
 * Correctly parses quotes, escaped quotes (""), commas inside quotes, and multiline cells.
 * Sanitizes cell values against formula injection.
 * 
 * @param {string} text Raw CSV content
 * @returns {string[][]} Array of row tokens
 */
export function parseRawCSV(text = '') {
  if (!text) return [];

  // 1. Strip UTF-8 Byte Order Mark (BOM) if present
  let cleanText = text;
  if (cleanText.charCodeAt(0) === 0xFEFF) {
    cleanText = cleanText.slice(1);
  }

  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let insideQuotes = false;
  let currentLineNumber = 1;
  let rowStartLine = 1;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (insideQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          // Escaped quote: "" -> "
          currentCell += '"';
          i++;
        } else {
          // Closing quote
          insideQuotes = false;
        }
      } else {
        if (char === '\r' && nextChar === '\n') {
          currentCell += '\r\n';
          currentLineNumber++;
          i++;
        } else if (char === '\n' || char === '\r') {
          currentCell += char;
          currentLineNumber++;
        } else {
          currentCell += char;
        }
      }
    } else {
      if (char === '"') {
        insideQuotes = true;
      } else if (char === ',') {
        currentRow.push(sanitizeParsedCSVCell(currentCell));
        currentCell = '';
      } else if (char === '\r') {
        if (nextChar === '\n') i++; // Handle CRLF
        currentRow.push(sanitizeParsedCSVCell(currentCell));
        currentRow.lineNumber = rowStartLine;
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        currentLineNumber++;
        rowStartLine = currentLineNumber;
      } else if (char === '\n') {
        currentRow.push(sanitizeParsedCSVCell(currentCell));
        currentRow.lineNumber = rowStartLine;
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        currentLineNumber++;
        rowStartLine = currentLineNumber;
      } else {
        currentCell += char;
      }
    }
  }

  // Push final cell and row if non-empty
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(sanitizeParsedCSVCell(currentCell));
    currentRow.lineNumber = rowStartLine;
    rows.push(currentRow);
  }

  // Filter out completely blank lines while preserving lineNumber metadata on each row
  return rows.filter(r => r.some(cell => cell.length > 0));
}

/**
 * Maps varying Arabic and English CSV headers to standardized schema fields.
 * @param {string} rawHeader
 * @returns {string|null}
 */
export function normalizeHeaderName(rawHeader = '') {
  const h = rawHeader.trim().toLowerCase().replace(/[\uFEFF]/g, '');
  if (['category', 'الفئة', 'فئة', 'التصنيف'].includes(h)) return 'category';
  if (['points', 'النقاط', 'نقاط', 'القيمة', 'درجة'].includes(h)) return 'points';
  if (['question_text', 'question', 'السؤال', 'نص السؤال', 'سؤال'].includes(h)) return 'question_text';
  if (['approved_answer', 'answer', 'الإجابة', 'الجواب', 'الإجابة المعتمدة', 'جواب'].includes(h)) return 'approved_answer';
  if (['hint', 'تلميح', 'التلميح'].includes(h)) return 'hint';
  if (['ai_hint', 'تلميح ذكاء', 'تلميح الذكاء', 'تلميح الذكاء الاصطناعي'].includes(h)) return 'ai_hint';
  return null;
}

/**
 * Validates a parsed CSV dataset against schema, point limits, recognized categories,
 * internal duplicate questions, and existing questions in the database.
 * 
 * @param {string[][]} rows 2D array of CSV rows
 * @param {Array<Object>} [existingQuestions=[]] Existing questions from DB for duplicate check
 * @returns {Object} Validation summary, valid rows, invalid rows, and error reports
 */
export function validateCSVRows(rows = [], existingQuestions = []) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      success: false,
      error: 'ملف CSV فارغ ولا يحتوي على بيانات.',
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      internalDuplicates: 0,
      dbDuplicates: 0
    };
  }

  const rawHeaders = rows[0];
  const fieldMap = {};
  rawHeaders.forEach((h, idx) => {
    const std = normalizeHeaderName(h);
    if (std) fieldMap[std] = idx;
  });

  const missingRequired = ['category', 'points', 'question_text', 'approved_answer'].filter(
    k => fieldMap[k] === undefined
  );

  if (missingRequired.length > 0) {
    const arabicNames = {
      category: 'الفئة (category)',
      points: 'النقاط (points)',
      question_text: 'السؤال (question_text)',
      approved_answer: 'الإجابة (approved_answer)'
    };
    return {
      success: false,
      error: `الملف يفتقد إلى الأعمدة الإلزامية التالية في السطر الأول: ${missingRequired.map(k => arabicNames[k] || k).join(', ')}`,
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      internalDuplicates: 0,
      dbDuplicates: 0
    };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    return {
      success: false,
      error: 'الملف يحتوي على ترويسة الأعمدة فقط بدون أي أسطر أسئلة.',
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      internalDuplicates: 0,
      dbDuplicates: 0
    };
  }

  if (dataRows.length > MAX_IMPORT_BATCH_SIZE) {
    return {
      success: false,
      error: `تجاوز الملف الحد الأقصى المسموح به للدفعة الواحدة (${MAX_IMPORT_BATCH_SIZE} سؤالاً). يحتوي الملف على ${dataRows.length} سطراً. يرجى تقسيم الملف.`,
      totalRows: dataRows.length,
      validRows: [],
      invalidRows: [],
      internalDuplicates: 0,
      dbDuplicates: 0
    };
  }

  // Pre-process existing questions into normalized set for rapid O(1) duplicate checks
  const existingNormalizedMap = new Map();
  (existingQuestions || []).forEach(q => {
    const text = q.question_text || q.question || '';
    const norm = normalizeArabicText(text);
    if (norm) existingNormalizedMap.set(norm, q.id);
  });

  const fileSeenQuestions = new Map();
  const validRows = [];
  const invalidRows = [];
  let internalDuplicates = 0;
  let dbDuplicates = 0;

  dataRows.forEach((row, index) => {
    const rowNum = typeof row.lineNumber === 'number' ? row.lineNumber : (index + 2);
    const rowErrors = [];

    const categoryRaw = row[fieldMap.category] || '';
    const pointsRaw = row[fieldMap.points] || '';
    const questionTextRaw = row[fieldMap.question_text] || '';
    const answerRaw = row[fieldMap.approved_answer] || '';
    const hintRaw = fieldMap.hint !== undefined ? (row[fieldMap.hint] || '') : '';
    const aiHintRaw = fieldMap.ai_hint !== undefined ? (row[fieldMap.ai_hint] || '') : '';

    // 1. Check required fields
    if (!categoryRaw) rowErrors.push('حقل الفئة مفقود أو فارغ.');
    if (!pointsRaw) rowErrors.push('حقل النقاط مفقود أو فارغ.');
    if (!questionTextRaw) rowErrors.push('نص السؤال فارغ.');
    if (!answerRaw) rowErrors.push('الإجابة المعتمدة فارغة.');

    // 2. Validate Points
    const pointsNum = parseInt(pointsRaw, 10);
    if (isNaN(pointsNum) || !ALLOWED_POINT_VALUES.includes(pointsNum)) {
      rowErrors.push(`قيمة النقاط "${pointsRaw}" غير صالحة. القيم المسموحة حصراً: ${ALLOWED_POINT_VALUES.join('، ')}.`);
    }

    // 3. Validate Category against valid game categories
    if (categoryRaw && !VALID_CATEGORY_IDS.includes(categoryRaw)) {
      rowErrors.push(`الفئة "${categoryRaw}" غير معروفة في قائمة فئات اللعبة المعتمدة.`);
    }

    // 4. Duplicate checks (local check for exact duplicates)
    const normalizedQuestion = normalizeArabicText(questionTextRaw);
    let isDuplicate = false;
    let duplicateNote = '';

    if (normalizedQuestion) {
      if (fileSeenQuestions.has(normalizedQuestion)) {
        internalDuplicates++;
        isDuplicate = true;
        const prev = fileSeenQuestions.get(normalizedQuestion);
        const prevRow = typeof prev === 'object' && prev !== null ? prev.rowNum : prev;
        duplicateNote = `سؤال مكرر داخل نفس الملف (مطابق للسطر ${prevRow}).`;
        rowErrors.push(duplicateNote);
      } else {
        fileSeenQuestions.set(normalizedQuestion, { rowNum, text: questionTextRaw, answer: answerRaw });
      }

      if (existingNormalizedMap.has(normalizedQuestion)) {
        dbDuplicates++;
        isDuplicate = true;
        const existingId = existingNormalizedMap.get(normalizedQuestion);
        duplicateNote = `سؤال موجود مسبقاً في بنك الأسئلة (المعرف: ${existingId}).`;
        rowErrors.push(duplicateNote);
      }
    }

    const rowItem = {
      rowNumber: rowNum,
      category: categoryRaw,
      points: pointsNum || 0,
      question_text: questionTextRaw,
      approved_answer: answerRaw,
      hint: hintRaw,
      ai_hint: aiHintRaw,
      isValid: rowErrors.length === 0,
      isDuplicate,
      errors: rowErrors
    };

    if (rowErrors.length === 0) {
      validRows.push(rowItem);
    } else {
      invalidRows.push(rowItem);
    }
  });

  return {
    success: true,
    totalRows: dataRows.length,
    validRows,
    invalidRows,
    internalDuplicates,
    dbDuplicates
  };
}

/**
 * Generates an empty CSV template encoded with UTF-8 BOM, including headers and sample row.
 * @returns {string} Ready-to-download CSV template
 */
export function generateCSVTemplate() {
  const BOM = '\uFEFF';
  const header = 'category,points,question_text,approved_answer,hint,ai_hint\r\n';
  const sample1 = '"مشاهير وشخصيات سورية",200,"من هو الشاعر السوري المعروف بشاعر المرأة والياسمين الدمشقي؟","نزار قباني","ولد في حي مئذنة الشحم بدمشق القديمة","نزار قباني"\r\n';
  const sample2 = '"دراما وتلفزيون سوري",400,"ما اسم الحارة الشامية التي دارت فيها أحداث المسلسل الكوميدي صح النوم؟","حارة كل مين إيدو إلو","بطولة دريد لحام ونهاد قلعي","حارة كل مين إيدو إلو"\r\n';
  return BOM + header + sample1 + sample2;
}

/**
 * Formats a server conflict detail object into a clear, user-friendly Arabic message.
 * Safely handles missing fields without producing 'undefined'.
 * 
 * @param {Object|string} detail Server conflict detail
 * @returns {string} Formatted Arabic error message
 */
export function formatServerConflictDetail(detail) {
  if (!detail) {
    return 'تعارض في بيانات السؤال.';
  }

  if (typeof detail === 'string') {
    return detail.trim() || 'تعارض في بيانات السؤال.';
  }

  const rowNum = typeof detail.rowNumber === 'number'
    ? detail.rowNumber
    : (typeof detail.row === 'number' ? detail.row : null);
  const rowPrefix = rowNum ? `السطر ${rowNum}: ` : '';

  const firstRow = typeof detail.firstRow === 'number'
    ? detail.firstRow
    : (typeof detail.matchedQuestion?.rowNumber === 'number' ? detail.matchedQuestion.rowNumber : null);

  const matchedId = (detail.matchedQuestion && detail.matchedQuestion.id !== undefined && detail.matchedQuestion.id !== null)
    ? detail.matchedQuestion.id
    : null;

  const matchedText = typeof detail.matchedQuestion?.question_text === 'string'
    ? detail.matchedQuestion.question_text.trim()
    : '';

  const matchType = detail.matchType || '';
  const isExact = matchType === 'exact_question' || (typeof detail.error === 'string' && detail.error.includes('مطابق'));

  // 1. Intra-file / intra-batch duplicate
  if (firstRow !== null) {
    const textSnippet = matchedText ? `: "${matchedText}"` : '';
    if (isExact) {
      return `${rowPrefix}السؤال مكرر مع سؤال آخر داخل الملف في السطر ${firstRow}${textSnippet}.`;
    }
    return `${rowPrefix}السؤال مشابه جدًا لسؤال آخر داخل الملف في السطر ${firstRow}${textSnippet}.`;
  }

  // 2. Database conflict with matchedId
  if (matchedId !== null) {
    const textSnippet = matchedText ? `: "${matchedText}"` : '';
    if (isExact) {
      return `${rowPrefix}يوجد سؤال مطابق مسبقًا في بنك الأسئلة (المعرف: ${matchedId})${textSnippet}.`;
    }
    return `${rowPrefix}السؤال مشابه جدًا لسؤال موجود مسبقًا في بنك الأسئلة (المعرف: ${matchedId})${textSnippet}.`;
  }

  // 3. Matched question text without ID or firstRow
  if (matchedText) {
    if (isExact) {
      return `${rowPrefix}يوجد سؤال مطابق مسبقًا في بنك الأسئلة: "${matchedText}".`;
    }
    return `${rowPrefix}السؤال مشابه جدًا لسؤال موجود مسبقًا: "${matchedText}".`;
  }

  // 4. Fallback to detail.error if provided
  if (typeof detail.error === 'string' && detail.error.trim()) {
    const errText = detail.error.trim();
    return rowPrefix ? `${rowPrefix}${errText}` : errText;
  }

  // 5. Ultimate fallback
  return rowPrefix ? `${rowPrefix}تعارض في بيانات السؤال.` : 'تعارض في بيانات السؤال.';
}

/**
 * Helper to determine if a CSV dataset can be submitted to the backend.
 * Enforces strict client-side gate: must succeed, have zero invalid rows, and at least 1 valid row.
 * 
 * @param {Object} validationResult Result from validateCSVRows
 * @returns {{ canSubmit: boolean, reason?: string }}
 */
export function canSubmitCSVImport(validationResult) {
  if (!validationResult || !validationResult.success) {
    return { canSubmit: false, reason: validationResult?.error || 'الملف غير صالح للاستيراد.' };
  }
  if (Array.isArray(validationResult.invalidRows) && validationResult.invalidRows.length > 0) {
    return {
      canSubmit: false,
      reason: `الملف يحتوي على ${validationResult.invalidRows.length} أسطر غير صالحة تمنع الاستيراد.`
    };
  }
  if (!Array.isArray(validationResult.validRows) || validationResult.validRows.length === 0) {
    return { canSubmit: false, reason: 'لا توجد أسطر صالحة للاستيراد.' };
  }
  return { canSubmit: true };
}

