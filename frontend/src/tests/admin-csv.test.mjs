import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRawCSV,
  normalizeHeaderName,
  normalizeArabicText,
  validateCSVRows,
  generateCSVTemplate,
  formatServerConflictDetail,
  canSubmitCSVImport,
  sanitizeCSVCellForExport,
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

// ============================================================================
// Phase 2C Tests — Admin Import UX, Formatting, Disclaimers, and Error Boundaries
// ============================================================================

test('Phase 2C — 1. Identifies both row numbers for internal duplicate questions', () => {
  const rows = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['مشاهير وشخصيات سورية', '200', 'من هو نزار قباني؟', 'شاعر'],
    ['مشاهير وشخصيات سورية', '400', 'سؤال آخر غير مكرر', 'جواب'],
    ['مشاهير وشخصيات سورية', '200', 'من هو نزار قباني؟', 'شاعر دمشقي']
  ];
  const res = validateCSVRows(rows);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 2);
  assert.equal(res.invalidRows.length, 1);
  const invalidRow = res.invalidRows[0];
  assert.equal(invalidRow.rowNumber, 4, 'Current conflicting row is row 4');
  assert.ok(invalidRow.errors[0].includes('للسطر 2'), 'Error message specifies original conflicting row 2');
});

test('Phase 2C — 2. Detects normalized intra-file similarity (tatweel, tashkeel, hamzas, letter variants)', () => {
  const rows = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['مشاهير وشخصيات سورية', '200', 'مَن هوَ نِزارُ قَبّاني؟', 'شاعر'],
    ['مشاهير وشخصيات سورية', '200', 'من هو نــــزار قبانى', 'شاعر'] // tatweel + alif maqsura
  ];
  const res = validateCSVRows(rows);

  assert.equal(res.success, true);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.invalidRows.length, 1);
  assert.equal(res.invalidRows[0].rowNumber, 3);
  assert.ok(res.invalidRows[0].errors[0].includes('للسطر 2'));
});

test('Phase 2C — 3. Displays server database conflict with matchedQuestion, ID, and text', () => {
  // Exact match from DB
  const exactDetail = {
    rowNumber: 12,
    matchType: 'exact_question',
    matchedQuestion: {
      id: 105,
      question_text: 'ما هي عاصمة سوريا؟',
      approved_answer: 'دمشق'
    }
  };
  const exactMsg = formatServerConflictDetail(exactDetail);
  assert.ok(exactMsg.includes('السطر 12:'));
  assert.ok(exactMsg.includes('المعرف: 105'));
  assert.ok(exactMsg.includes('ما هي عاصمة سوريا؟'));
  assert.ok(exactMsg.includes('مطابق'));
  assert.ok(!exactMsg.includes('undefined'));

  // Near duplicate from DB
  const nearDetail = {
    rowNumber: 15,
    matchType: 'strong_similarity',
    matchedQuestion: {
      id: 210,
      question_text: 'ما عاصمة القطر العربي السوري؟',
      approved_answer: 'دمشق'
    }
  };
  const nearMsg = formatServerConflictDetail(nearDetail);
  assert.ok(nearMsg.includes('السطر 15:'));
  assert.ok(nearMsg.includes('المعرف: 210'));
  assert.ok(nearMsg.includes('مشابه جدًا'));
  assert.ok(!nearMsg.includes('undefined'));
});

test('Phase 2C — 4. Displays server intra-batch conflict with firstRow', () => {
  const intraDetail = {
    rowNumber: 12,
    firstRow: 5,
    matchType: 'exact_question',
    matchedQuestion: {
      rowNumber: 5,
      question_text: 'أين يقع الجامع الأموي؟',
      approved_answer: 'دمشق'
    }
  };
  const msg = formatServerConflictDetail(intraDetail);
  assert.ok(msg.includes('السطر 12:'));
  assert.ok(msg.includes('السطر 5'));
  assert.ok(msg.includes('مكرر مع سؤال آخر داخل الملف'));
  assert.ok(msg.includes('أين يقع الجامع الأموي؟'));
  assert.ok(!msg.includes('undefined'));
});

test('Phase 2C — 5. Safely handles missing fields without producing "undefined"', () => {
  const testCases = [
    {},
    null,
    undefined,
    { rowNumber: 7 },
    { error: 'خطأ غير محدد' },
    { rowNumber: 9, error: 'قيمة غير صالحة' },
    { matchType: 'exact_question', matchedQuestion: { id: 88 } },
    { firstRow: 3 },
    { matchedQuestion: { question_text: '' } },
    'رسالة خطأ نصية مباشرة'
  ];

  for (const tc of testCases) {
    const formatted = formatServerConflictDetail(tc);
    assert.equal(typeof formatted, 'string');
    assert.ok(formatted.length > 0);
    assert.ok(!formatted.includes('undefined'), `Output contains 'undefined' for input: ${JSON.stringify(tc)}`);
  }
});

test('Phase 2C — 6. Differentiates 400, 409, and 500 error scenarios', () => {
  // 400 Bad Request: intra-batch duplicate
  const err400 = {
    status: 400,
    error: 'فشل استيراد الدفعة: يوجد 1 سؤال مكرر داخل الدفعة نفسها.',
    details: [{
      rowNumber: 8,
      firstRow: 3,
      matchType: 'exact_question',
      matchedQuestion: { rowNumber: 3, question_text: 'سؤال داخل الدفعة' }
    }]
  };
  assert.equal(err400.status, 400);
  const formatted400 = formatServerConflictDetail(err400.details[0]);
  assert.ok(formatted400.includes('السطر 8:'));
  assert.ok(formatted400.includes('السطر 3'));

  // 409 Conflict: database near-duplicate
  const err409 = {
    status: 409,
    error: 'فشل استيراد الدفعة: يوجد 1 سؤال مكرر وموجود مسبقاً في بنك الأسئلة.',
    details: [{
      rowNumber: 10,
      matchType: 'normalized_match',
      matchedQuestion: { id: 55, question_text: 'سؤال موجود في بنك الأسئلة' }
    }]
  };
  assert.equal(err409.status, 409);
  const formatted409 = formatServerConflictDetail(err409.details[0]);
  assert.ok(formatted409.includes('السطر 10:'));
  assert.ok(formatted409.includes('المعرف: 55'));

  // 500 Server Error
  const err500 = {
    status: 500,
    error: 'حدث خطأ بقاعدة البيانات أثناء حفظ الدفعة.',
    details: []
  };
  assert.equal(err500.status, 500);
  assert.ok(err500.error.includes('خطأ بقاعدة البيانات'));
});

test('Phase 2C — 7. Blocks import submission when local errors exist or no valid rows', () => {
  // Null / unvalidated
  assert.equal(canSubmitCSVImport(null).canSubmit, false);

  // Success is false
  assert.equal(canSubmitCSVImport({ success: false, error: 'الملف فارغ' }).canSubmit, false);

  // Has invalid rows
  const withErrors = {
    success: true,
    validRows: [{ rowNumber: 2, question_text: 'سؤال صالح' }],
    invalidRows: [{ rowNumber: 3, errors: ['الفئة غير معروفة'] }]
  };
  const gateWithErrors = canSubmitCSVImport(withErrors);
  assert.equal(gateWithErrors.canSubmit, false);
  assert.ok(gateWithErrors.reason.includes('أسطر غير صالحة تمنع الاستيراد'));

  // Zero valid rows
  const zeroValid = {
    success: true,
    validRows: [],
    invalidRows: []
  };
  assert.equal(canSubmitCSVImport(zeroValid).canSubmit, false);

  // Clean and valid
  const clean = {
    success: true,
    validRows: [{ rowNumber: 2, question_text: 'سؤال صالح' }],
    invalidRows: []
  };
  assert.equal(canSubmitCSVImport(clean).canSubmit, true);
});

test('Phase 2C — 8. Preserves 200 questions limit, categories, and allowed points rules', () => {
  assert.equal(MAX_IMPORT_BATCH_SIZE, 200);

  // Invalid point value (e.g. 300)
  const rowsInvalidPoints = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['مشاهير وشخصيات سورية', '300', 'سؤال بنقاط 300', 'جواب']
  ];
  const resPoints = validateCSVRows(rowsInvalidPoints);
  assert.equal(resPoints.validRows.length, 0);
  assert.equal(resPoints.invalidRows.length, 1);
  assert.ok(resPoints.invalidRows[0].errors.some(e => e.includes('غير صالحة')));

  // Invalid category
  const rowsInvalidCat = [
    ['category', 'points', 'question_text', 'approved_answer'],
    ['فئة فضائية غير مسجلة', '200', 'سؤال فئة غريبة', 'جواب']
  ];
  const resCat = validateCSVRows(rowsInvalidCat);
  assert.equal(resCat.validRows.length, 0);
  assert.equal(resCat.invalidRows.length, 1);
  assert.ok(resCat.invalidRows[0].errors.some(e => e.includes('غير معروفة')));
});

test('Phase 3 Security: CSV Formula Injection (DDE) prevention on export & import', () => {
  // 1. Export cell escaping: prefixes formula triggers with single quote
  assert.equal(sanitizeCSVCellForExport('=1+1'), "'=1+1");
  assert.equal(sanitizeCSVCellForExport('+cmd|'), "'+cmd|");
  assert.equal(sanitizeCSVCellForExport('-SUM(A1:A10)'), "'-SUM(A1:A10)");
  assert.equal(sanitizeCSVCellForExport('@calc'), "'@calc");
  assert.equal(sanitizeCSVCellForExport('\tcmd'), "'\tcmd");
  assert.equal(sanitizeCSVCellForExport('نص سليم'), 'نص سليم');

  // 2. Import parser stripping: strips dangerous leading formula triggers
  const maliciousCSV = 'category,points,question_text,approved_answer\n"مشاهير وشخصيات سورية",200,"=cmd|/C calc","@1234"';
  const parsed = parseRawCSV(maliciousCSV);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1][2], 'cmd|/C calc');
  assert.equal(parsed[1][3], '1234');
});


