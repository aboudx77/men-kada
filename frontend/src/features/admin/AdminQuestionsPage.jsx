import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowRight,
  Plus,
  Upload,
  Download,
  Search,
  Pencil,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  FileSpreadsheet,
  AlertCircle,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  X,
  Image,
  Volume2,
  Video
} from 'lucide-react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { ALL_CATEGORIES } from '../../data/categories.js';
import ConfirmModal from '../../components/ConfirmModal.jsx';
import useModalBehavior from '../../hooks/useModalBehavior.js';
import {
  parseRawCSV,
  validateCSVRows,
  generateCSVTemplate,
  formatServerConflictDetail,
  canSubmitCSVImport,
  ALLOWED_POINT_VALUES
} from './csvParser.js';
import { sanitizeSecureMediaUrl } from '../../utils/security.js';
import {
  fetchAdminQuestions,
  fetchQuestionBankSummary,
  createAdminQuestion,
  updateAdminQuestion,
  deleteAdminQuestion,
  getEdgeFunctionUrl
} from './adminService.js';

const PAGE_SIZE = 50;

export function AdminQuestionsPage({ onBack, hasClerk }) {
  const { getToken } = useAuth();
  const { user, isSignedIn } = useUser();

  // Questions Data
  const [questions, setQuestions] = useState([]);
  const [totalQuestionsCount, setTotalQuestionsCount] = useState(0);
  const [summaryData, setSummaryData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [isEdgeConnected, setIsEdgeConnected] = useState(false);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedPoints, setSelectedPoints] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [order, setOrder] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);

  // Status Alerts
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: string }

  // Question Form Modal State (Add / Edit)
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(null); // null = Add, Object = Edit
  const [formData, setFormData] = useState({
    category: ALL_CATEGORIES[0]?.id || 'مشاهير وشخصيات سورية',
    points: 200,
    question_text: '',
    approved_answer: '',
    hint: '',
    ai_hint: '',
    media_type: 'none',
    media_url: ''
  });
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [formErrors, setFormErrors] = useState({});
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Delete Confirm Modal State
  const [deleteConfirmState, setDeleteConfirmState] = useState({
    isOpen: false,
    question: null,
    isLowTierWarning: false
  });
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  // CSV Import Modal State
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importValidationResult, setImportValidationResult] = useState(null);
  const [serverImportResult, setServerImportResult] = useState(null);
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState('');

  // Lock scroll when modals open
  useModalBehavior(formModalOpen, () => setFormModalOpen(false));
  useModalBehavior(importModalOpen, () => {
    setImportModalOpen(false);
    setServerImportResult(null);
  });

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Load full bank summary for health checks and sufficiency indicators
  const loadSummary = useCallback(async () => {
    try {
      const res = await fetchQuestionBankSummary(getToken);
      if (Array.isArray(res.summary)) {
        setSummaryData(res.summary);
      }
    } catch {
      // Non-blocking summary load failure
    }
  }, [getToken]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadSummary();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSummary]);

  // Load questions with server-side pagination, sorting, and filters
  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetchAdminQuestions(getToken, {
        search: searchQuery,
        category: selectedCategory,
        points: selectedPoints,
        sortBy,
        order,
        page: currentPage,
        limit: PAGE_SIZE
      });
      if (res.error) {
        setFetchError(res.error);
      }
      setQuestions(res.questions || []);
      setTotalQuestionsCount(res.total ?? (res.questions ? res.questions.length : 0));
      setIsEdgeConnected(Boolean(res.isEdgeConnected));
    } catch (err) {
      setFetchError(err.message || 'فشل الاتصال بقاعدة البيانات.');
    } finally {
      setLoading(false);
    }
  }, [getToken, searchQuery, selectedCategory, selectedPoints, sortBy, order, currentPage]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadQuestions();
    }, 0);
    return () => clearTimeout(t);
  }, [loadQuestions]);

  // Compute category health counts to detect vulnerable categories
  // Uses full summaryData if available to ensure accurate board sufficiency checks
  const categoryHealth = useMemo(() => {
    const health = {};
    ALL_CATEGORIES.filter(c => !c.locked).forEach(c => {
      health[c.id] = { 200: 0, 400: 0, tier3: 0, total: 0 };
    });

    const dataset = summaryData.length > 0 ? summaryData : questions;
    dataset.forEach(q => {
      const cat = q.category;
      if (!health[cat]) health[cat] = { 200: 0, 400: 0, tier3: 0, total: 0 };
      const pts = Number(q.points);
      if (pts === 200) health[cat][200]++;
      else if (pts === 400) health[cat][400]++;
      else if (pts === 600 || pts === 800) health[cat].tier3++;
      health[cat].total++;
    });

    return health;
  }, [summaryData, questions]);

  const totalPages = Math.max(1, Math.ceil(totalQuestionsCount / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  // Handle Form Open (Add / Edit)
  const openAddModal = () => {
    setEditingQuestion(null);
    setFormData({
      category: ALL_CATEGORIES[0]?.id || 'مشاهير وشخصيات سورية',
      points: 200,
      question_text: '',
      approved_answer: '',
      hint: '',
      ai_hint: '',
      media_type: 'none',
      media_url: ''
    });
    setMediaLoadError(false);
    setFormErrors({});
    setFormModalOpen(true);
  };

  const openEditModal = (q) => {
    setEditingQuestion(q);
    setFormData({
      category: q.category || ALL_CATEGORIES[0]?.id,
      points: Number(q.points) || 200,
      question_text: q.question_text || '',
      approved_answer: q.approved_answer || '',
      hint: q.hint || '',
      ai_hint: q.ai_hint || '',
      media_type: q.media_type || 'none',
      media_url: q.media_url || ''
    });
    setMediaLoadError(false);
    setFormErrors({});
    setFormModalOpen(true);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    const errors = {};
    if (!formData.category) errors.category = 'يرجى تحديد الفئة.';
    if (!ALLOWED_POINT_VALUES.includes(Number(formData.points))) errors.points = 'قيمة النقاط غير صالحة.';
    if (!formData.question_text.trim()) errors.question_text = 'نص السؤال مطلوب.';
    if (!formData.approved_answer.trim()) errors.approved_answer = 'الإجابة المعتمدة مطلوبة.';

    if (formData.media_type && formData.media_type !== 'none') {
      const trimmedUrl = (formData.media_url || '').trim();
      if (!trimmedUrl) {
        errors.media_url = 'رابط الوسائط مطلوب عند اختيار نوع وسائط.';
      } else {
        const sanitized = sanitizeSecureMediaUrl(trimmedUrl);
        if (!sanitized) {
          errors.media_url = 'رابط الوسائط غير آمن أو غير صالح. يجب أن يبدأ بـ https:// أو مسار محلي آمن.';
        }
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormSubmitting(true);
    try {
      if (editingQuestion) {
        await updateAdminQuestion(editingQuestion.id, formData, getToken);
        showToast('تم تحديث السؤال بنجاح.');
      } else {
        await createAdminQuestion(formData, getToken);
        showToast('تمت إضافة السؤال الجديد بنجاح.');
      }
      setFormModalOpen(false);
      await loadQuestions();
      await loadSummary();
    } catch (err) {
      const msg = err.message || 'فشلت العملية.';
      showToast(msg, 'error');
      if (msg.includes('موجود مسبقاً') || msg.includes('مكرر')) {
        setFormErrors(prev => ({ ...prev, question_text: msg }));
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  // Handle Delete
  const requestDelete = (q) => {
    const catStats = categoryHealth[q.category];
    const pts = Number(q.points);
    const tierCount = pts === 200 ? catStats?.[200] : pts === 400 ? catStats?.[400] : catStats?.tier3;
    const isLowTierWarning = (tierCount || 0) <= 2;

    setDeleteConfirmState({
      isOpen: true,
      question: q,
      isLowTierWarning
    });
  };

  const executeDelete = async () => {
    const q = deleteConfirmState.question;
    if (!q) return;

    setDeleteSubmitting(true);
    try {
      await deleteAdminQuestion(q.id, getToken);
      showToast(`تم حذف السؤال رقم ${q.id} بنجاح.`);
      setDeleteConfirmState({ isOpen: false, question: null, isLowTierWarning: false });
      await loadQuestions();
      await loadSummary();
    } catch (err) {
      showToast(err.message || 'فشل حذف السؤال.', 'error');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  // CSV Import Handlers
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast('نوع الملف غير مدعوم. يرجى اختيار ملف بتنسيق CSV.', 'error');
      e.target.value = '';
      return;
    }

    const MAX_CSV_SIZE = 2 * 1024 * 1024; // 2MB
    if (file.size > MAX_CSV_SIZE) {
      showToast('حجم ملف الـ CSV كبير جداً (الحد الأقصى 2 ميجابايت).', 'error');
      e.target.value = '';
      return;
    }

    setSelectedFileName(file.name);
    setServerImportResult(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result || '';
      const parsedRows = parseRawCSV(content);
      const validation = validateCSVRows(parsedRows, questions);
      setImportValidationResult(validation);
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleExecuteImport = async () => {
    const gateCheck = canSubmitCSVImport(importValidationResult);
    if (!gateCheck.canSubmit) {
      showToast(gateCheck.reason || 'لا يمكن استيراد الملف لوجود أخطاء تمنع الاستيراد.', 'error');
      return;
    }

    const rowsToImport = importValidationResult.validRows;

    setImportSubmitting(true);
    setServerImportResult(null);

    try {
      const payload = rowsToImport.map(r => ({
        rowNumber: r.rowNumber,
        category: r.category,
        points: r.points,
        question_text: r.question_text,
        approved_answer: r.approved_answer,
        hint: r.hint,
        ai_hint: r.ai_hint
      }));

      const edgeUrl = getEdgeFunctionUrl();
      if (!edgeUrl) {
        throw new Error('رابط Supabase Edge Function غير متوفر في متغيرات البيئة.');
      }

      let token = null;
      if (typeof getToken === 'function') {
        try {
          token = await getToken();
        } catch (tokenErr) {
          console.warn('Failed to retrieve Clerk token:', tokenErr);
        }
      }

      if (!token) {
        throw new Error('يجب تسجيل الدخول بحساب المشرف المعتمد لإجراء هذه العملية.');
      }

      const res = await fetch(`${edgeUrl}?action=import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ questions: payload })
      });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const errorDetails = Array.isArray(json.details)
          ? json.details
          : (json.details ? [json.details] : []);

        const statusCategory = res.status === 409
          ? 'تعارض مع بنك الأسئلة'
          : res.status === 400
          ? 'تعارض داخل الملف أو خطأ تحقق'
          : res.status === 500
          ? 'خطأ في خادم قاعدة البيانات'
          : 'فشل الاستيراد';

        const fallbackMsg = res.status === 409
          ? 'تعارض مع بنك الأسئلة: تم رفض الاستيراد بالكامل لوجود أسئلة مكررة أو شديدة الشبه.'
          : res.status === 400
          ? 'بيانات الاستيراد غير صالحة أو تحتوي على تكرار بين أسطر الملف.'
          : 'حدث خطأ في خادم قاعدة البيانات أثناء معالجة الاستيراد.';

        setServerImportResult({
          status: res.status,
          category: statusCategory,
          message: json.error || fallbackMsg,
          details: errorDetails
        });

        showToast(json.error || `${statusCategory} (رمز الخطأ: ${res.status}).`, 'error');
        return;
      }

      showToast(json.message || `تم استيراد ${json.importedCount || payload.length} سؤالاً بنجاح.`);
      setImportModalOpen(false);
      setImportValidationResult(null);
      setServerImportResult(null);
      setSelectedFileName('');
      await loadQuestions();
      await loadSummary();
    } catch (err) {
      setServerImportResult({
        status: 500,
        category: 'خطأ في الاتصال',
        message: err.message || 'حدث خطأ غير متوقع أثناء معالجة طلب الاستيراد.',
        details: []
      });
      showToast(err.message || 'فشل استيراد الأسئلة.', 'error');
    } finally {
      setImportSubmitting(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csvContent = generateCSVTemplate();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'قالب_أسئلة_مين_قدا.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="admin-page-root" style={{ minHeight: '100vh', background: 'var(--bg-page)', direction: 'rtl', padding: '24px 16px' }}>
      {/* Toast Alert */}
      {toast && (
        <div style={{
          position: 'fixed',
          top: '20px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1000,
          background: toast.type === 'error' ? '#ef4444' : '#10b981',
          color: '#ffffff',
          padding: '12px 24px',
          borderRadius: 'var(--radius-pill)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontWeight: 700,
          fontSize: '0.95rem'
        }}>
          {toast.type === 'error' ? <XCircle size={20} /> : <CheckCircle2 size={20} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Container */}
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        {/* Header Bar */}
        <header style={{
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-lg)',
          padding: '20px 24px',
          boxShadow: 'var(--shadow-sm)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '20px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <button
              type="button"
              onClick={onBack}
              style={{
                background: '#f1f5f9',
                border: 'none',
                borderRadius: '50%',
                width: '40px',
                height: '40px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text-main)'
              }}
              title="الرجوع للرئيسية"
            >
              <ArrowRight size={20} />
            </button>
            <div>
              <h1 style={{ fontSize: '1.45rem', fontWeight: 900, color: 'var(--syrian-black)', margin: 0 }}>
                لوحة إدارة بنك الأسئلة
              </h1>
              <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                إدارة الأسئلة، فحص مستويات النقاط، والاستيراد المجمع من CSV
                {hasClerk && isSignedIn && user && (
                  <span style={{ marginRight: '8px', color: '#0284c7', fontWeight: 700 }}>
                    • المشرف: {user.primaryEmailAddress?.emailAddress || user.firstName || 'حساب المشرف'}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={openAddModal}
              style={{
                background: 'var(--syrian-green)',
                color: '#ffffff',
                border: 'none',
                padding: '9px 18px',
                borderRadius: 'var(--radius-pill)',
                fontWeight: 800,
                fontSize: '0.92rem',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Plus size={18} />
              <span>سؤال جديد</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setImportModalOpen(true);
                setImportValidationResult(null);
                setServerImportResult(null);
                setSelectedFileName('');
              }}
              style={{
                background: '#0284c7',
                color: '#ffffff',
                border: 'none',
                padding: '9px 18px',
                borderRadius: 'var(--radius-pill)',
                fontWeight: 800,
                fontSize: '0.92rem',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Upload size={18} />
              <span>استيراد CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              style={{
                background: '#f8fafc',
                color: 'var(--text-main)',
                border: '1px solid var(--border-color)',
                padding: '9px 16px',
                borderRadius: 'var(--radius-pill)',
                fontWeight: 700,
                fontSize: '0.92rem',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
              title="تحميل قالب CSV فارغ يحتوي على الترويسة وأمثلة صالحة"
            >
              <Download size={17} />
              <span>تحميل القالب</span>
            </button>

            <button
              type="button"
              onClick={() => {
                loadQuestions();
                loadSummary();
              }}
              style={{
                background: '#f8fafc',
                border: '1px solid var(--border-color)',
                borderRadius: '50%',
                width: '38px',
                height: '38px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text-secondary)'
              }}
              title="تحديث القائمة"
            >
              <RefreshCw size={17} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </header>

        {/* Security / Environment Notice */}
        {!isEdgeConnected && (
          <div style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 'var(--radius-md)',
            padding: '12px 18px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            color: '#92400e',
            fontSize: '0.9rem'
          }}>
            <AlertCircle size={22} style={{ flexShrink: 0 }} />
            <div>
              <strong>وضع القراءة المباشرة:</strong> دالة Edge Function الإدارية لم يتم استدعاؤها أو لم تُنشر بعد. يتم عرض الأسئلة حالياً بوضع القراءة العامة. أي عملية إضافة أو تعديل أو حذف تتطلب اتصال الدالة الخادومية وتوفر حساب المشرف المعتمد.
            </div>
          </div>
        )}

        {fetchError && (
          <div style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 'var(--radius-md)',
            padding: '12px 18px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            color: '#991b1b',
            fontSize: '0.9rem'
          }}>
            <ShieldAlert size={22} style={{ flexShrink: 0 }} />
            <div>{fetchError}</div>
          </div>
        )}

        {/* Category Balance Status Strip */}
        <div style={{
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-lg)',
          padding: '18px 20px',
          border: '1px solid var(--border-color)',
          boxShadow: 'var(--shadow-sm)',
          marginBottom: '20px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--syrian-black)', margin: 0 }}>
              مؤشر كفاية وتوازن بنك الأسئلة (لكل فئة ومستوى)
            </h3>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              إجمالي الأسئلة في البنك: <strong>{summaryData.length > 0 ? summaryData.length : totalQuestionsCount}</strong> سؤالاً
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
            {ALL_CATEGORIES.filter(c => !c.locked).map(cat => {
              const stats = categoryHealth[cat.id] || { 200: 0, 400: 0, tier3: 0, total: 0 };
              const isLow = stats[200] < 2 || stats[400] < 2 || stats.tier3 < 2;

              return (
                <div
                  key={cat.id}
                  style={{
                    background: isLow ? '#fff1f2' : '#f8fafc',
                    border: `1px solid ${isLow ? '#fecdd3' : '#e2e8f0'}`,
                    borderRadius: 'var(--radius-md)',
                    padding: '10px 14px',
                    fontSize: '0.85rem'
                  }}
                >
                  <div style={{ fontWeight: 800, color: isLow ? '#be123c' : 'var(--text-main)', marginBottom: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{cat.title}</span>
                    {isLow && <AlertTriangle size={15} color="#be123c" title="يوجد نقص في أحد المستويات (أقل من سؤالين)" />}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                    <span>200: <strong>{stats[200]}</strong></span>
                    <span>400: <strong>{stats[400]}</strong></span>
                    <span>800: <strong>{stats.tier3}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Filters & Search Row */}
        <div style={{
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-lg)',
          padding: '16px 20px',
          border: '1px solid var(--border-color)',
          boxShadow: 'var(--shadow-sm)',
          marginBottom: '20px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '14px',
          alignItems: 'center'
        }}>
          {/* Search Box */}
          <div style={{ flex: '1 1 280px', position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={18} style={{ position: 'absolute', right: '14px', color: '#94a3b8', pointerEvents: 'none' }} />
            <input
              type="text"
              placeholder="ابحث برقم السؤال، نصه، أو إجابته..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              style={{
                width: '100%',
                padding: '9px 40px 9px 16px',
                borderRadius: 'var(--radius-pill)',
                border: '1px solid var(--border-color)',
                fontFamily: 'inherit',
                fontSize: '0.92rem',
                outline: 'none'
              }}
            />
          </div>

          {/* Category Filter */}
          <div style={{ minWidth: '180px' }}>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setCurrentPage(1);
              }}
              style={{
                width: '100%',
                padding: '9px 14px',
                borderRadius: 'var(--radius-pill)',
                border: '1px solid var(--border-color)',
                fontFamily: 'inherit',
                fontSize: '0.9rem',
                background: '#ffffff'
              }}
            >
              <option value="all">جميع الفئات</option>
              {ALL_CATEGORIES.map(c => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>

          {/* Points Filter */}
          <div style={{ minWidth: '140px' }}>
            <select
              value={selectedPoints}
              onChange={(e) => {
                setSelectedPoints(e.target.value);
                setCurrentPage(1);
              }}
              style={{
                width: '100%',
                padding: '9px 14px',
                borderRadius: 'var(--radius-pill)',
                border: '1px solid var(--border-color)',
                fontFamily: 'inherit',
                fontSize: '0.9rem',
                background: '#ffffff'
              }}
            >
              <option value="all">جميع النقاط</option>
              <option value="200">200 نقطة</option>
              <option value="400">400 نقطة</option>
              <option value="600">600 نقطة</option>
              <option value="800">800 نقطة</option>
            </select>
          </div>

          {/* Sort Selector */}
          <div style={{ minWidth: '190px' }}>
            <select
              value={`${sortBy}:${order}`}
              onChange={(e) => {
                const [newSortBy, newOrder] = e.target.value.split(':');
                setSortBy(newSortBy);
                setOrder(newOrder);
                setCurrentPage(1);
              }}
              aria-label="ترتيب الأسئلة"
              title="ترتيب الأسئلة"
              style={{
                width: '100%',
                padding: '9px 14px',
                borderRadius: 'var(--radius-pill)',
                border: '1px solid var(--border-color)',
                fontFamily: 'inherit',
                fontSize: '0.9rem',
                background: '#ffffff',
                color: 'var(--text-main)',
                cursor: 'pointer'
              }}
            >
              <option value="created_at:desc">الأحدث إضافة</option>
              <option value="points:asc">النقاط: تصاعدي (200 ← 800)</option>
              <option value="points:desc">النقاط: تنازلي (800 ← 200)</option>
            </select>
          </div>

          {(searchQuery || selectedCategory !== 'all' || selectedPoints !== 'all' || sortBy !== 'created_at' || order !== 'desc') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setSelectedPoints('all');
                setSortBy('created_at');
                setOrder('desc');
                setCurrentPage(1);
              }}
              style={{
                background: 'none',
                border: 'none',
                color: '#64748b',
                cursor: 'pointer',
                fontSize: '0.85rem',
                fontWeight: 700
              }}
            >
              إلغاء الفلاتر
            </button>
          )}

          <div style={{ marginRight: 'auto', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            النتائج: <strong>{totalQuestionsCount}</strong>
          </div>
        </div>

        {/* Questions Table */}
        <div style={{
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-color)',
          boxShadow: 'var(--shadow-sm)',
          overflow: 'hidden'
        }}>
          {loading ? (
            <div style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              <RefreshCw size={28} className="spin" style={{ margin: '0 auto 12px' }} />
              <div>جاري تحميل بنك الأسئلة...</div>
            </div>
          ) : questions.length === 0 ? (
            <div style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              <FileSpreadsheet size={36} color="#cbd5e1" style={{ margin: '0 auto 12px' }} />
              <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-main)', marginBottom: '4px' }}>
                لا توجد أسئلة تطابق معايير البحث
              </div>
              <div style={{ fontSize: '0.9rem' }}>جرب تعديل الفلاتر أو إضافة سؤال جديد.</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right', fontSize: '0.9rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', fontWeight: 800 }}>
                    <th style={{ padding: '12px 16px', width: '60px' }}>#</th>
                    <th style={{ padding: '12px 16px', width: '150px' }}>الفئة</th>
                    <th style={{ padding: '12px 16px', width: '90px' }}>النقاط</th>
                    <th style={{ padding: '12px 16px', minWidth: '300px' }}>نص السؤال</th>
                    <th style={{ padding: '12px 16px', minWidth: '180px' }}>الإجابة المعتمدة</th>
                    <th style={{ padding: '12px 16px', width: '110px', textAlign: 'center' }}>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {questions.map((q, idx) => (
                    <tr
                      key={q.id || idx}
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        transition: 'background-color 0.15s'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f8fafc'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    >
                      <td style={{ padding: '12px 16px', color: '#94a3b8', fontWeight: 700 }}>
                        {q.id}
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: 'var(--text-main)' }}>
                        <span style={{
                          display: 'inline-block',
                          padding: '3px 10px',
                          borderRadius: 'var(--radius-pill)',
                          background: '#f1f5f9',
                          fontSize: '0.82rem'
                        }}>
                          {q.category}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 800 }}>
                        <span style={{
                          color: q.points >= 800 ? '#ce1126' : q.points >= 400 ? '#ea580c' : '#007a3d'
                        }}>
                          {q.points}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-main)', lineHeight: 1.5 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span>{q.question_text}</span>
                          {q.media_type && q.media_type !== 'none' && q.media_url && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '2px 8px',
                                borderRadius: 'var(--radius-pill)',
                                background: q.media_type === 'image' ? '#ecfdf5' : q.media_type === 'audio' ? '#eff6ff' : '#fef2f2',
                                color: q.media_type === 'image' ? '#047857' : q.media_type === 'audio' ? '#1d4ed8' : '#b91c1c',
                                border: `1px solid ${q.media_type === 'image' ? '#a7f3d0' : q.media_type === 'audio' ? '#bfdbfe' : '#fecaca'}`,
                                fontSize: '0.75rem',
                                fontWeight: 700
                              }}
                              title={`وسائط مرفقة: ${q.media_type === 'image' ? 'صورة' : q.media_type === 'audio' ? 'مقطع صوتي' : 'مقطع فيديو'}`}
                            >
                              {q.media_type === 'image' && <Image size={13} />}
                              {q.media_type === 'audio' && <Volume2 size={13} />}
                              {q.media_type === 'video' && <Video size={13} />}
                              <span>{q.media_type === 'image' ? 'صورة' : q.media_type === 'audio' ? 'صوت' : 'فيديو'}</span>
                            </span>
                          )}
                        </div>
                        {q.hint && (
                          <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
                            تلميح: {q.hint}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: 'var(--syrian-green)' }}>
                        {q.approved_answer}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => openEditModal(q)}
                            style={{
                              background: '#f1f5f9',
                              border: 'none',
                              borderRadius: '6px',
                              width: '32px',
                              height: '32px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              color: '#0284c7'
                            }}
                            title="تعديل السؤال"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDelete(q)}
                            style={{
                              background: '#fef2f2',
                              border: 'none',
                              borderRadius: '6px',
                              width: '32px',
                              height: '32px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              color: '#ce1126'
                            }}
                            title="حذف السؤال"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div style={{
              padding: '14px 20px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.88rem'
            }}>
              <span style={{ color: 'var(--text-secondary)' }}>
                صفحة <strong>{safeCurrentPage}</strong> من <strong>{totalPages}</strong>
              </span>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    background: safeCurrentPage <= 1 ? '#f1f5f9' : '#ffffff',
                    color: safeCurrentPage <= 1 ? '#94a3b8' : 'var(--text-main)',
                    cursor: safeCurrentPage <= 1 ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <ChevronRight size={16} />
                  <span>السابق</span>
                </button>

                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    background: safeCurrentPage >= totalPages ? '#f1f5f9' : '#ffffff',
                    color: safeCurrentPage >= totalPages ? '#94a3b8' : 'var(--text-main)',
                    cursor: safeCurrentPage >= totalPages ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span>التالي</span>
                  <ChevronLeft size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* ADD / EDIT QUESTION MODAL */}
      {/* ==================================================================== */}
      {formModalOpen && (
        <div
          className="modal-overlay"
          style={{ zIndex: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setFormModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-content"
            style={{ maxWidth: '580px', width: '92%', padding: '28px 24px', textAlign: 'right', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              style={{
                position: 'absolute',
                top: '18px',
                left: '18px',
                background: '#f1f5f9',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#475569'
              }}
            >
              <X size={18} />
            </button>

            <h3 style={{ fontSize: '1.3rem', fontWeight: 900, marginBottom: '18px', color: 'var(--syrian-black)' }}>
              {editingQuestion ? `تعديل السؤال رقم ${editingQuestion.id}` : 'إضافة سؤال جديد'}
            </h3>

            <form onSubmit={handleFormSubmit}>
              {/* Category & Points in one row */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                    الفئة *
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      fontFamily: 'inherit'
                    }}
                  >
                    {ALL_CATEGORIES.map(c => (
                      <option key={c.id} value={c.id}>{c.title}</option>
                    ))}
                  </select>
                  {formErrors.category && <span style={{ color: '#ef4444', fontSize: '0.8rem' }}>{formErrors.category}</span>}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                    النقاط *
                  </label>
                  <select
                    value={formData.points}
                    onChange={(e) => setFormData({ ...formData, points: Number(e.target.value) })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      fontFamily: 'inherit'
                    }}
                  >
                    <option value={200}>200 نقطة (سهل)</option>
                    <option value={400}>400 نقطة (متوسط)</option>
                    <option value={600}>600 نقطة (مستوى متقدم)</option>
                    <option value={800}>800 نقطة (صعب / تحدي)</option>
                  </select>
                  {formErrors.points && <span style={{ color: '#ef4444', fontSize: '0.8rem' }}>{formErrors.points}</span>}
                </div>
              </div>

              {/* Question Text */}
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                  نص السؤال *
                </label>
                <textarea
                  rows={3}
                  value={formData.question_text}
                  onChange={(e) => {
                    setFormData({ ...formData, question_text: e.target.value });
                    if (formErrors.question_text) {
                      setFormErrors(prev => {
                        const next = { ...prev };
                        delete next.question_text;
                        return next;
                      });
                    }
                  }}
                  placeholder="اكتب السؤال بصيغة محددة وموجزة..."
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: formErrors.question_text ? '1.5px solid #ef4444' : '1px solid var(--border-color)',
                    fontFamily: 'inherit',
                    fontSize: '0.92rem',
                    resize: 'vertical'
                  }}
                />
                {formErrors.question_text && <span style={{ color: '#ef4444', fontSize: '0.8rem' }}>{formErrors.question_text}</span>}
              </div>

              {/* Approved Answer */}
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                  الإجابة المعتمدة *
                </label>
                <input
                  type="text"
                  value={formData.approved_answer}
                  onChange={(e) => setFormData({ ...formData, approved_answer: e.target.value })}
                  placeholder="الإجابة الصحيحة الدقيقة..."
                  style={{
                    width: '100%',
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    fontFamily: 'inherit',
                    fontSize: '0.92rem'
                  }}
                />
                {formErrors.approved_answer && <span style={{ color: '#ef4444', fontSize: '0.8rem' }}>{formErrors.approved_answer}</span>}
              </div>

              {/* Hint & AI Hint */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '20px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                    تلميح عادي (اختياري)
                  </label>
                  <input
                    type="text"
                    value={formData.hint}
                    onChange={(e) => setFormData({ ...formData, hint: e.target.value })}
                    placeholder="تلميح مقرب للإجابة..."
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      fontFamily: 'inherit',
                      fontSize: '0.88rem'
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                    تلميح الذكاء الاصطناعي (اختياري)
                  </label>
                  <input
                    type="text"
                    value={formData.ai_hint}
                    onChange={(e) => setFormData({ ...formData, ai_hint: e.target.value })}
                    placeholder="تلميح لكارت اسأل الـAi..."
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      fontFamily: 'inherit',
                      fontSize: '0.88rem'
                    }}
                  />
                </div>
              </div>

              {/* Media Attachment (Optional) */}
              <div style={{
                background: '#f8fafc',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
                padding: '14px',
                marginBottom: '20px'
              }}>
                <div style={{ display: 'grid', gridTemplateColumns: formData.media_type !== 'none' ? '1fr 2fr' : '1fr', gap: '12px', alignItems: 'flex-start' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                      نوع الوسائط المرفقة
                    </label>
                    <select
                      value={formData.media_type}
                      onChange={(e) => {
                        setFormData({
                          ...formData,
                          media_type: e.target.value,
                          media_url: e.target.value === 'none' ? '' : formData.media_url
                        });
                        setMediaLoadError(false);
                      }}
                      style={{
                        width: '100%',
                        padding: '9px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-color)',
                        fontFamily: 'inherit',
                        fontSize: '0.88rem',
                        background: '#ffffff'
                      }}
                    >
                      <option value="none">بدون وسائط</option>
                      <option value="image">صورة (Image)</option>
                      <option value="audio">مقطع صوتي (Audio)</option>
                      <option value="video">مقطع فيديو (Video)</option>
                    </select>
                  </div>

                  {formData.media_type !== 'none' && (
                    <div>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 800, marginBottom: '6px' }}>
                        رابط الوسائط المباشر (URL) *
                      </label>
                      <input
                        type="url"
                        value={formData.media_url}
                        onChange={(e) => {
                          setFormData({ ...formData, media_url: e.target.value });
                          setMediaLoadError(false);
                        }}
                        placeholder="https://..."
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontFamily: 'inherit',
                          fontSize: '0.88rem',
                          background: '#ffffff',
                          direction: 'ltr'
                        }}
                      />
                      {formErrors.media_url && <span style={{ color: '#ef4444', fontSize: '0.8rem', display: 'block', marginTop: '4px' }}>{formErrors.media_url}</span>}
                    </div>
                  )}
                </div>

                {/* Live Preview Box */}
                {formData.media_type !== 'none' && formData.media_url.trim() && (
                  <div style={{
                    marginTop: '12px',
                    padding: '12px',
                    background: '#ffffff',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--border-color)',
                    textAlign: 'center'
                  }}>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700, marginBottom: '8px' }}>
                      معاينة الوسائط المباشرة:
                    </div>

                    {mediaLoadError ? (
                      <div style={{ color: '#b91c1c', fontSize: '0.82rem', fontWeight: 600 }}>
                        تعذر تحميل الوسائط من هذا الرابط. يرجى التأكد من أن الرابط مباشر وصالح.
                      </div>
                    ) : (
                      <>
                        {formData.media_type === 'image' && Boolean(sanitizeSecureMediaUrl(formData.media_url)) && (
                          <img
                            src={sanitizeSecureMediaUrl(formData.media_url)}
                            alt="معاينة"
                            className="max-h-36 rounded-md object-contain border border-slate-700 mx-auto"
                            onError={() => setMediaLoadError(true)}
                            style={{ maxHeight: '9rem', maxWidth: '100%', borderRadius: '6px', margin: '0 auto', display: 'block' }}
                          />
                        )}
                        {formData.media_type === 'audio' && Boolean(sanitizeSecureMediaUrl(formData.media_url)) && (
                          <audio
                            controls
                            src={sanitizeSecureMediaUrl(formData.media_url)}
                            className="w-full max-w-sm mx-auto mt-2"
                            onError={() => setMediaLoadError(true)}
                            style={{ width: '100%', maxWidth: '380px', margin: '8px auto 0', display: 'block' }}
                          />
                        )}
                        {formData.media_type === 'video' && Boolean(sanitizeSecureMediaUrl(formData.media_url)) && (
                          <video
                            controls
                            src={sanitizeSecureMediaUrl(formData.media_url)}
                            className="max-h-36 rounded-md border border-slate-700 mx-auto mt-2"
                            onError={() => setMediaLoadError(true)}
                            style={{ maxHeight: '9rem', maxWidth: '100%', borderRadius: '6px', margin: '8px auto 0', display: 'block' }}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  style={{
                    padding: '10px 18px',
                    borderRadius: 'var(--radius-pill)',
                    border: '1px solid var(--border-color)',
                    background: '#ffffff',
                    cursor: 'pointer',
                    fontWeight: 700
                  }}
                >
                  إلغاء
                </button>

                <button
                  type="submit"
                  disabled={formSubmitting}
                  style={{
                    padding: '10px 24px',
                    borderRadius: 'var(--radius-pill)',
                    border: 'none',
                    background: 'var(--syrian-green)',
                    color: '#ffffff',
                    cursor: formSubmitting ? 'not-allowed' : 'pointer',
                    fontWeight: 800
                  }}
                >
                  {formSubmitting ? 'جاري الحفظ...' : (editingQuestion ? 'حفظ التعديلات' : 'إضافة السؤال')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ==================================================================== */}
      {/* CSV BULK IMPORT MODAL */}
      {/* ==================================================================== */}
      {importModalOpen && (
        <div
          className="modal-overlay"
          style={{ zIndex: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => {
            if (!importSubmitting) {
              setImportModalOpen(false);
              setServerImportResult(null);
            }
          }}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-content"
            style={{ maxWidth: '780px', width: '94%', maxHeight: '88vh', overflowY: 'auto', padding: '28px 24px', textAlign: 'right', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={importSubmitting}
              onClick={() => {
                setImportModalOpen(false);
                setServerImportResult(null);
              }}
              style={{
                position: 'absolute',
                top: '18px',
                left: '18px',
                background: '#f1f5f9',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                cursor: importSubmitting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#475569'
              }}
            >
              <X size={18} />
            </button>

            <h3 style={{ fontSize: '1.35rem', fontWeight: 900, marginBottom: '6px', color: 'var(--syrian-black)' }}>
              استيراد مجمّع للأسئلة من ملف CSV
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginBottom: '18px' }}>
              ارفع ملف CSV يحتوي على الأعمدة الإلزامية: <code>category, points, question_text, approved_answer</code>
            </p>

            {/* File Input Dropzone */}
            <div style={{
              border: '2px dashed #cbd5e1',
              borderRadius: 'var(--radius-lg)',
              padding: '24px',
              textAlign: 'center',
              background: '#f8fafc',
              marginBottom: '20px',
              cursor: importSubmitting ? 'not-allowed' : 'pointer'
            }}>
              <FileSpreadsheet size={40} color="#0284c7" style={{ margin: '0 auto 10px' }} />
              <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: '4px' }}>
                {selectedFileName ? selectedFileName : 'اضغط لاختيار ملف CSV أو اسحبه هنا'}
              </div>
              <div style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: '12px' }}>
                يدعم اللغة العربية وتشفير UTF-8 مع أو بدون BOM (بحد أقصى 200 سؤال للدفعة)
              </div>
              <input
                type="file"
                accept=".csv"
                disabled={importSubmitting}
                onChange={handleFileChange}
                style={{ display: 'none' }}
                id="csv-file-input"
              />
              <label
                htmlFor="csv-file-input"
                style={{
                  display: 'inline-block',
                  padding: '8px 20px',
                  borderRadius: 'var(--radius-pill)',
                  background: importSubmitting ? '#94a3b8' : '#0284c7',
                  color: '#ffffff',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  cursor: importSubmitting ? 'not-allowed' : 'pointer'
                }}
              >
                تحديد الملف
              </label>
            </div>

            {/* Server Import Result / Conflicts */}
            {serverImportResult && (
              <div style={{
                background: serverImportResult.status === 409 ? '#fff7ed' : (serverImportResult.status === 500 ? '#fef2f2' : '#fff1f2'),
                border: `1px solid ${serverImportResult.status === 409 ? '#fed7aa' : (serverImportResult.status === 500 ? '#fecaca' : '#fecdd3')}`,
                borderRadius: 'var(--radius-md)',
                padding: '16px 18px',
                marginBottom: '18px'
              }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: serverImportResult.details?.length > 0 ? '12px' : 0 }}>
                  <AlertTriangle
                    size={24}
                    style={{
                      flexShrink: 0,
                      color: serverImportResult.status === 409 ? '#c2410c' : '#dc2626'
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                      <span style={{
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        padding: '2px 10px',
                        borderRadius: 'var(--radius-pill)',
                        background: serverImportResult.status === 409 ? '#ea580c' : (serverImportResult.status === 500 ? '#991b1b' : '#dc2626'),
                        color: '#ffffff'
                      }}>
                        {serverImportResult.status === 409
                          ? 'رمز 409 — تعارض مع بنك الأسئلة'
                          : serverImportResult.status === 400
                          ? 'رمز 400 — تعارض داخل الملف أو خطأ تحقق'
                          : serverImportResult.status === 500
                          ? 'رمز 500 — خطأ في الخادم'
                          : `رمز ${serverImportResult.status || 'خطأ'}`}
                      </span>
                      <strong style={{
                        fontSize: '0.92rem',
                        color: serverImportResult.status === 409 ? '#9a3412' : '#991b1b'
                      }}>
                        {serverImportResult.status === 409
                          ? 'تم إلغاء الاستيراد بالكامل للحفاظ على الذرية وعدم تكرار الأسئلة'
                          : serverImportResult.status === 400
                          ? 'تم رفض الاستيراد لوجود تعارضات داخل الملف نفسه'
                          : 'فشل استيراد الأسئلة'}
                      </strong>
                    </div>
                    <p style={{
                      fontSize: '0.88rem',
                      margin: 0,
                      color: serverImportResult.status === 409 ? '#7c2d12' : '#7f1d1d'
                    }}>
                      {serverImportResult.message}
                    </p>
                  </div>
                </div>

                {/* Server Conflict Details Table */}
                {Array.isArray(serverImportResult.details) && serverImportResult.details.length > 0 && (
                  <div style={{ marginTop: '12px' }}>
                    <div style={{
                      fontWeight: 800,
                      fontSize: '0.88rem',
                      color: serverImportResult.status === 409 ? '#9a3412' : '#991b1b',
                      marginBottom: '8px'
                    }}>
                      تفاصيل الأسطر المتعارضة ({serverImportResult.details.length} تعارض مرصود من الخادم):
                    </div>
                    <div style={{
                      maxHeight: '180px',
                      overflowY: 'auto',
                      border: `1px solid ${serverImportResult.status === 409 ? '#fed7aa' : '#fecdd3'}`,
                      borderRadius: 'var(--radius-md)',
                      background: '#ffffff',
                      fontSize: '0.82rem'
                    }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
                        <thead>
                          <tr style={{
                            background: serverImportResult.status === 409 ? '#ffedd5' : '#fee2e2',
                            color: serverImportResult.status === 409 ? '#9a3412' : '#991b1b'
                          }}>
                            <th style={{ padding: '8px 12px', width: '70px' }}>السطر</th>
                            <th style={{ padding: '8px 12px', width: '110px' }}>نوع التعارض</th>
                            <th style={{ padding: '8px 12px' }}>تفاصيل الرسالة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {serverImportResult.details.map((detail, idx) => {
                            const rowNum = typeof detail?.rowNumber === 'number'
                              ? detail.rowNumber
                              : (typeof detail?.row === 'number' ? detail.row : (idx + 1));
                            const isExact = detail?.matchType === 'exact_question';
                            const matchTypeLabel = isExact
                              ? 'تطابق تام'
                              : (detail?.matchType ? 'تشابه قريب' : (serverImportResult.status === 409 ? 'تعارض بنك الأسئلة' : 'تعارض محلي'));
                            const formattedMsg = formatServerConflictDetail(detail);

                            return (
                              <tr key={idx} style={{
                                borderBottom: '1px solid #f1f5f9',
                                background: idx % 2 === 0 ? '#ffffff' : '#fafafa'
                              }}>
                                <td style={{ padding: '8px 12px', fontWeight: 800, color: '#334155' }}>
                                  {rowNum}
                                </td>
                                <td style={{ padding: '8px 12px' }}>
                                  <span style={{
                                    padding: '2px 6px',
                                    borderRadius: 'var(--radius-pill)',
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    background: isExact ? '#fee2e2' : '#ffedd5',
                                    color: isExact ? '#991b1b' : '#9a3412'
                                  }}>
                                    {matchTypeLabel}
                                  </span>
                                </td>
                                <td style={{ padding: '8px 12px', color: '#1e293b' }}>
                                  {formattedMsg}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Validation Preview */}
            {importValidationResult && (
              <div>
                {!importValidationResult.success ? (
                  <div style={{
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: 'var(--radius-md)',
                    padding: '14px 18px',
                    color: '#991b1b',
                    fontSize: '0.9rem',
                    marginBottom: '18px'
                  }}>
                    <strong>خطأ في فحص الملف:</strong> {importValidationResult.error}
                  </div>
                ) : (
                  <div>
                    {/* Scope Disclaimer */}
                    <div style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: 'var(--radius-md)',
                      padding: '10px 14px',
                      color: '#475569',
                      fontSize: '0.82rem',
                      marginBottom: '14px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}>
                      <AlertCircle size={18} style={{ flexShrink: 0, color: '#0284c7' }} />
                      <span>
                        الفحص المحلي يتحقق من صحة الأعمدة والتكرار داخل الملف فقط. سيقوم الخادم بالتحقق النهائي الموثوق لكشف الأسئلة المتطابقة والمتشابهة مع كامل قاعدة البيانات قبل الحفظ.
                      </span>
                    </div>

                    {/* Summary Badges */}
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' }}>
                      <div style={{ padding: '8px 14px', borderRadius: 'var(--radius-md)', background: '#f1f5f9', fontSize: '0.85rem' }}>
                        إجمالي الأسطر: <strong>{importValidationResult.totalRows}</strong>
                      </div>
                      <div style={{ padding: '8px 14px', borderRadius: 'var(--radius-md)', background: '#ecfdf5', color: '#065f46', fontSize: '0.85rem' }}>
                        الأسئلة الصالحة: <strong>{importValidationResult.validRows.length}</strong>
                      </div>
                      {importValidationResult.invalidRows.length > 0 && (
                        <div style={{ padding: '8px 14px', borderRadius: 'var(--radius-md)', background: '#fef2f2', color: '#991b1b', fontSize: '0.85rem' }}>
                          الأسطر غير الصالحة: <strong>{importValidationResult.invalidRows.length}</strong>
                        </div>
                      )}
                      {(importValidationResult.internalDuplicates > 0 || importValidationResult.dbDuplicates > 0) && (
                        <div style={{ padding: '8px 14px', borderRadius: 'var(--radius-md)', background: '#fffbeb', color: '#92400e', fontSize: '0.85rem' }}>
                          تكرار مكتشف محلياً: <strong>{importValidationResult.internalDuplicates + importValidationResult.dbDuplicates}</strong>
                        </div>
                      )}
                    </div>

                    {/* Invalid Rows Table if any */}
                    {importValidationResult.invalidRows.length > 0 && (
                      <div style={{ marginBottom: '18px' }}>
                        <div style={{
                          background: '#fef2f2',
                          border: '1px solid #fecaca',
                          borderRadius: 'var(--radius-md)',
                          padding: '12px 16px',
                          color: '#991b1b',
                          fontSize: '0.88rem',
                          marginBottom: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px'
                        }}>
                          <AlertTriangle size={22} style={{ flexShrink: 0, color: '#dc2626' }} />
                          <div>
                            <strong>تم إيقاف الاستيراد:</strong> يحتوي الملف على <strong>{importValidationResult.invalidRows.length}</strong> أسطر غير صالحة. وفقاً لمعايير النظام، يُحظر الاستيراد الجزئي لتجنب فقدان البيانات أو تشوه بنك الأسئلة. يجب تصحيح الأخطاء الموضحة أدناه في ملف CSV ثم إعادة رفعه.
                          </div>
                        </div>

                        <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#be123c', marginBottom: '8px' }}>
                          تفاصيل الأخطاء المرصودة (يجب تصحيحها في الملف):
                        </div>
                        <div style={{ maxHeight: '180px', overflowY: 'auto', border: '1px solid #fecdd3', borderRadius: 'var(--radius-md)', fontSize: '0.82rem' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
                            <thead>
                              <tr style={{ background: '#fff1f2', color: '#9f1239' }}>
                                <th style={{ padding: '8px 12px', width: '70px' }}>السطر</th>
                                <th style={{ padding: '8px 12px' }}>نص السؤال</th>
                                <th style={{ padding: '8px 12px' }}>سبب الخطأ</th>
                              </tr>
                            </thead>
                            <tbody>
                              {importValidationResult.invalidRows.map((inv, idx) => (
                                <tr key={idx} style={{ borderBottom: '1px solid #ffe4e6' }}>
                                  <td style={{ padding: '8px 12px', fontWeight: 800 }}>{inv.rowNumber}</td>
                                  <td style={{ padding: '8px 12px' }}>{inv.question_text || '(فارغ)'}</td>
                                  <td style={{ padding: '8px 12px', color: '#be123c' }}>{inv.errors.join(' | ')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Valid Rows Preview */}
                    {importValidationResult.validRows.length > 0 && (
                      <div style={{ marginBottom: '18px' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#065f46', marginBottom: '8px' }}>
                          معاينة أولية للأسئلة الصالحة ({importValidationResult.validRows.length} سؤالاً جاهزة للحفظ):
                        </div>
                        <div style={{ maxHeight: '160px', overflowY: 'auto', border: '1px solid #a7f3d0', borderRadius: 'var(--radius-md)', fontSize: '0.82rem' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
                            <thead>
                              <tr style={{ background: '#ecfdf5', color: '#065f46' }}>
                                <th style={{ padding: '8px 12px', width: '120px' }}>الفئة</th>
                                <th style={{ padding: '8px 12px', width: '60px' }}>النقاط</th>
                                <th style={{ padding: '8px 12px' }}>السؤال</th>
                                <th style={{ padding: '8px 12px' }}>الإجابة</th>
                              </tr>
                            </thead>
                            <tbody>
                              {importValidationResult.validRows.slice(0, 8).map((v, idx) => (
                                <tr key={idx} style={{ borderBottom: '1px solid #d1fae5' }}>
                                  <td style={{ padding: '8px 12px' }}>{v.category}</td>
                                  <td style={{ padding: '8px 12px', fontWeight: 800 }}>{v.points}</td>
                                  <td style={{ padding: '8px 12px' }}>{v.question_text}</td>
                                  <td style={{ padding: '8px 12px', color: 'var(--syrian-green)' }}>{v.approved_answer}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {importValidationResult.validRows.length > 8 && (
                          <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                            + {importValidationResult.validRows.length - 8} أسئلة صالحة أخرى ستُحفظ في نفس الدفعة.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
              <button
                type="button"
                disabled={importSubmitting}
                onClick={() => {
                  setImportModalOpen(false);
                  setServerImportResult(null);
                }}
                style={{
                  padding: '10px 18px',
                  borderRadius: 'var(--radius-pill)',
                  border: '1px solid var(--border-color)',
                  background: '#ffffff',
                  cursor: importSubmitting ? 'not-allowed' : 'pointer',
                  fontWeight: 700
                }}
              >
                إلغاء
              </button>

              {importValidationResult?.success && (
                <button
                  type="button"
                  disabled={importSubmitting || importValidationResult.invalidRows.length > 0 || importValidationResult.validRows.length === 0}
                  onClick={handleExecuteImport}
                  style={{
                    padding: '10px 24px',
                    borderRadius: 'var(--radius-pill)',
                    border: 'none',
                    background: (importSubmitting || importValidationResult.invalidRows.length > 0 || importValidationResult.validRows.length === 0) ? '#cbd5e1' : 'var(--syrian-green)',
                    color: (importSubmitting || importValidationResult.invalidRows.length > 0 || importValidationResult.validRows.length === 0) ? '#64748b' : '#ffffff',
                    cursor: (importSubmitting || importValidationResult.invalidRows.length > 0 || importValidationResult.validRows.length === 0) ? 'not-allowed' : 'pointer',
                    fontWeight: 800
                  }}
                  title={importValidationResult.invalidRows.length > 0 ? 'يجب تصحيح جميع أخطاء الملف أولاً لتفعيل زر الاستيراد' : ''}
                >
                  {importSubmitting 
                    ? 'جاري الاستيراد...' 
                    : importValidationResult.invalidRows.length > 0
                    ? `تعذّر الاستيراد (${importValidationResult.invalidRows.length} أخطاء بالملف)`
                    : `تأكيد واستيراد (${importValidationResult.validRows.length} سؤالاً)`
                  }
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* DELETE CONFIRMATION MODAL */}
      {/* ==================================================================== */}
      <ConfirmModal
        isOpen={deleteConfirmState.isOpen}
        title="تأكيد حذف السؤال"
        message={
          deleteConfirmState.isLowTierWarning
            ? `⚠️ تنبيه هام: هذا السؤال ينتمي لفئة "${deleteConfirmState.question?.category}" ذات الرصيد المنخفض. حذفه قد يجعل هذا المستوى يحتوي على أقل من سؤالين مما قد يتسبب في تكرار السؤال نفسه بين الفريقين أثناء المباراة! هل أنت متأكد من الحذف؟`
            : `هل أنت متأكد من حذف السؤال رقم ${deleteConfirmState.question?.id} (${deleteConfirmState.question?.question_text?.slice(0, 40)}...) نهائياً من قاعدة البيانات؟`
        }
        confirmText={deleteSubmitting ? 'جاري الحذف...' : 'نعم، حذف السؤال'}
        cancelText="إلغاء والاحتفاظ به"
        isDanger={true}
        onConfirm={executeDelete}
        onCancel={() => setDeleteConfirmState({ isOpen: false, question: null, isLowTierWarning: false })}
      />
    </div>
  );
}

export default AdminQuestionsPage;
