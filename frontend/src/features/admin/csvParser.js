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
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel/harakat
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[.,!؟?;:—\-_'"`~()[\]{}]/g, '') // strip punctuation
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Parses raw CSV string into a 2D array of strings.
 * Correctly parses quotes, escaped quotes (""), commas inside quotes, and multiline cells.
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
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (char === '\r') {
        if (nextChar === '\n') i++; // Handle CRLF
        currentRow.push(currentCell.trim());
        currentRow.lineNumber = rowStartLine;
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        currentLineNumber++;
        rowStartLine = currentLineNumber;
      } else if (char === '\n') {
        currentRow.push(currentCell.trim());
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
    currentRow.push(currentCell.trim());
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

    // 4. Duplicate checks
    const normalizedQuestion = normalizeArabicText(questionTextRaw);
    let isDuplicate = false;
    let duplicateNote = '';

    if (normalizedQuestion) {
      if (fileSeenQuestions.has(normalizedQuestion)) {
        internalDuplicates++;
        isDuplicate = true;
        const prevRow = fileSeenQuestions.get(normalizedQuestion);
        duplicateNote = `سؤال مكرر داخل نفس الملف (مطابق للسطر ${prevRow}).`;
        rowErrors.push(duplicateNote);
      } else {
        fileSeenQuestions.set(normalizedQuestion, rowNum);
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
