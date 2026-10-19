import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRawCSV,
  normalizeHeaderName,
  normalizeArabicText,
  validateCSVRows,
  generateCSVTemplate,
  MAX_IMPORT_BATCH_SIZE
} from '../features/admin/csvParser.js';

test('CSV Parser: Strips UTF-8 BOM and parses simple rows', () => {
  const input = '\uFEFFcategory,points,question_text,approved_answer\n"مشاهير وشخصيات سورية",200,"سؤال تجريبي","إجابة"';
  const rows = parseRawCSV(input);

  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], 'category');
  assert.equal(rows[1][0], 'مشاهير وشخصيات سورية');
  assert.equal(rows[1][1], '200');
  assert.equal(rows[1][2], 'سؤال تجريبي');
  assert.equal(rows[1][3], 'إجابة');
});

test('CSV Parser: Correctly handles commas inside quotes and escaped quotes', () => {
  const input = 'category,points,question_text,approved_answer\n"دراما وتلفزيون سوري",400,"سؤال يحتوي على فاصلة, واقتباس ""مزدوج"" هنا","إجابة، صحيحة"';
  const rows = parseRawCSV(input);

  assert.equal(rows.length, 2);
  assert.equal(rows[1][2], 'سؤال يحتوي على فاصلة, واقتباس "مزدوج" هنا');
  assert.equal(rows[1][3], 'إجابة، صحيحة');
});

test('CSV Parser: Handles Windows CRLF and trailing empty lines', () => {
  const input = 'category,points,question_text,approved_answer\r\n"مطبخ ونَفَس أكل",200,"أكلة شامية","شاورما"\r\n\r\n';
  const rows = parseRawCSV(input);

  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], 'مطبخ ونَفَس أكل');
  assert.equal(rows[1][3], 'شاورما');
});

test('Header Normalization: Maps Arabic and English variants', () => {
  assert.equal(normalizeHeaderName('الفئة'), 'category');
  assert.equal(normalizeHeaderName('category'), 'category');
  assert.equal(normalizeHeaderName('النقاط'), 'points');
  assert.equal(normalizeHeaderName('السؤال'), 'question_text');
  assert.equal(normalizeHeaderName('الإجابة المعتمدة'), 'approved_answer');
  assert.equal(normalizeHeaderName('التلميح'), 'hint');
  assert.equal(normalizeHeaderName('تلميح الذكاء الاصطناعي'), 'ai_hint');
  assert.equal(normalizeHeaderName('عمود غير معروف'), null);
});

test('Arabic Normalization: Normalizes hamzas, tashkeel, and punctuation', () => {
  const t1 = 'مَن هوَ نِزارُ قَبّاني؟';
  const t2 = 'من هو نزار قباني';
  assert.equal(normalizeArabicText(t1), normalizeArabicText(t2));
});

test('Validation: Rejects missing required headers', () => {
  const rows = [
    ['الفئة', 'السؤال'], // missing points & approved_answer
    ['مشاهير وشخصيات سورية', 'سؤال 1']
  ];
  const res = validateCSVRows(rows);

  assert.equal(res.success, false);
  assert.ok(res.error.includes('النقاط'));
  assert.ok(res.error.includes('الإجابة'));
});

test('Validation: Detects invalid point values and unknown categories', () => {
  const rows = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['فئة غير موجودة إطلاقاً', '500', 'سؤال غير صالح', 'جواب'], // 500 is not in 200,400,600,800
    ['مشاهير وشخصيات سورية', '200', 'سؤال صالح تماماً', 'جواب سليم']
  ];
  const res = validateCSVRows(rows);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.invalidRows.length, 1);

  const invalid = res.invalidRows[0];
  assert.equal(invalid.rowNumber, 2);
  assert.ok(invalid.errors.some(e => e.includes('غير معروفة')));
  assert.ok(invalid.errors.some(e => e.includes('غير صالحة')));
});

test('Validation: Detects internal duplicates within the same file', () => {
  const rows = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['مشاهير وشخصيات سورية', '200', 'من هو نزار قباني؟', 'شاعر دمشقي'],
    ['مشاهير وشخصيات سورية', '200', 'من هو نزار قباني ؟', 'شاعر دمشقي'] // same normalized text
  ];
  const res = validateCSVRows(rows);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.invalidRows.length, 1);
  assert.equal(res.internalDuplicates, 1);
  assert.ok(res.invalidRows[0].errors[0].includes('مكرر داخل نفس الملف'));
});

test('Validation: Detects duplicates against existing database questions', () => {
  const existingQuestions = [
    { id: 99, category: 'مشاهير وشخصيات سورية', points: 200, question_text: 'من هو نزار قباني؟', approved_answer: 'شاعر' }
  ];
  const rows = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['مشاهير وشخصيات سورية', '200', '  من هو نزار قباني؟  ', 'شاعر']
  ];
  const res = validateCSVRows(rows, existingQuestions);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 0);
  assert.equal(res.invalidRows.length, 1);
  assert.equal(res.dbDuplicates, 1);
  assert.ok(res.invalidRows[0].errors[0].includes('المعرف: 99'));
});

test('Validation: Rejects files exceeding MAX_IMPORT_BATCH_SIZE (200 rows)', () => {
  const header = ['category', 'points', 'question_text', 'approved_answer'];
  const rows = [header];
  for (let i = 0; i < MAX_IMPORT_BATCH_SIZE + 5; i++) {
    rows.push(['مشاهير وشخصيات سورية', '200', `سؤال تجريبي رقم ${i}`, 'إجابة']);
  }

  const res = validateCSVRows(rows);
  assert.equal(res.success, false);
  assert.ok(res.error.includes('تجاوز الملف الحد الأقصى'));
});

test('Template Generator: Generates ready-to-use CSV with BOM and valid sample rows', () => {
  const csv = generateCSVTemplate();
  assert.equal(csv.charCodeAt(0), 0xFEFF); // Has BOM

  const parsed = parseRawCSV(csv);
  assert.ok(parsed.length >= 3); // Header + 2 samples

  const validated = validateCSVRows(parsed);
  assert.equal(validated.success, true);
  assert.equal(validated.validRows.length, 2);
  assert.equal(validated.invalidRows.length, 0);
});
