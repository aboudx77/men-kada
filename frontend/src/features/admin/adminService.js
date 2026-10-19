/**
 * adminService.js
 * Client-side communication service for administrative question management.
 * Dispatches all mutations to the secure Supabase Edge Function using Clerk session JWT.
 * Enforces fail-safe boundaries: writes are NEVER attempted via the public anonymous key.
 */

import { supabase } from '../../lib/supabase.js';

const env = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
const SUPABASE_URL = env.VITE_SUPABASE_URL || '';

/**
 * Returns the full URL to the admin-questions Edge Function.
 */
export function getEdgeFunctionUrl() {
  if (!SUPABASE_URL) return '';
  return `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/admin-questions`;
}

/**
 * Helper to build authenticated fetch headers using Clerk session token.
 * 
 * @param {Function} getToken Clerk useAuth().getToken callback
 * @returns {Promise<HeadersInit>}
 */
async function getAuthHeaders(getToken) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (typeof getToken === 'function') {
    try {
      const token = await getToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    } catch (err) {
      console.warn('Failed to retrieve Clerk session token:', err);
    }
  }

  return headers;
}

/**
 * Fetches the questions list for administration.
 * Attempts authenticated Edge Function first; gracefully falls back to public read
 * if the Edge Function is pending deployment, noting read-only state.
 * 
 * @param {Function} getToken
 * @param {Object} [filters={}]
 * @param {string} [filters.search]
 * @param {string} [filters.category]
 * @param {number|string} [filters.points]
 * @param {string} [filters.sortBy]
 * @param {string} [filters.sort_by]
 * @param {string} [filters.order]
 * @param {number} [filters.limit]
 * @param {number} [filters.page]
 * @param {number} [filters.offset]
 * @returns {Promise<{ questions: Array<Object>, total?: number, pagination?: Object, isEdgeConnected: boolean, error?: string }>}
 */
export async function fetchAdminQuestions(getToken, filters = {}) {
  const edgeUrl = getEdgeFunctionUrl();

  if (edgeUrl) {
    try {
      const headers = await getAuthHeaders(getToken);
      const url = new URL(edgeUrl);
      if (filters.search) url.searchParams.set('search', filters.search);
      if (filters.category && filters.category !== 'all') url.searchParams.set('category', filters.category);
      if (filters.points && filters.points !== 'all') url.searchParams.set('points', String(filters.points));
      const sortBy = filters.sortBy || filters.sort_by;
      if (sortBy) url.searchParams.set('sort_by', sortBy);
      if (filters.order) url.searchParams.set('order', filters.order);
      if (filters.limit) url.searchParams.set('limit', String(filters.limit));
      if (filters.page) url.searchParams.set('page', String(filters.page));
      if (filters.offset !== undefined) url.searchParams.set('offset', String(filters.offset));

      const res = await fetch(url.toString(), {
        method: 'GET',
        headers,
      });

      if (res.ok) {
        const json = await res.json();
        const questions = json.questions || [];
        const total = json.total ?? (json.pagination?.total ?? questions.length);
        return {
          questions,
          total,
          pagination: json.pagination || null,
          isEdgeConnected: true
        };
      }

      if (res.status === 401 || res.status === 403) {
        const errJson = await res.json().catch(() => ({}));
        return {
          questions: [],
          total: 0,
          isEdgeConnected: true,
          error: errJson.error || 'غير مصرح: يجب أن يكون حسابك مسجلاً ضمن قائمة المشرفين المصرح لهم (ADMIN_USER_IDS).'
        };
      }
    } catch (e) {
      console.warn('Edge Function connection failed, falling back to direct public read:', e);
    }
  }

  // Fallback to direct public read via anon key for listing only
  try {
    const limit = Math.min(Math.max(1, Number(filters.limit) || 50), 200);
    const offset = Math.max(0, Number(filters.offset) || (filters.page ? (Number(filters.page) - 1) * limit : 0));

    const rawSortBy = (filters.sortBy || filters.sort_by || 'created_at').toLowerCase().trim();
    const isPoints = rawSortBy === 'points';
    const rawOrder = (filters.order || 'desc').toLowerCase().trim();
    const isAscending = rawOrder === 'asc';

    let query = supabase
      .from('questions')
      .select('*', { count: 'exact' });

    if (isPoints) {
      query = query
        .order('points', { ascending: isAscending })
        .order('id', { ascending: true });
    } else {
      // Safe sorting for date/newest (created_at or id):
      // Orders by id descending to yield newest questions first, avoiding
      // "column questions.created_at does not exist" on databases lacking created_at column.
      query = query.order('id', { ascending: isAscending });
    }

    if (filters.category && filters.category !== 'all') {
      query = query.eq('category', filters.category);
    }
    if (filters.points && filters.points !== 'all') {
      query = query.eq('points', Number(filters.points));
    }

    query = query.range(offset, offset + limit - 1);

    const { data, count, error } = await query;
    if (error) {
      return { questions: [], total: 0, isEdgeConnected: false, error: error.message };
    }

    let questions = (data || []).map(q => ({
      ...q,
      question_text: q.question_text || q.question || '',
      approved_answer: q.approved_answer || q.answer || '',
      hint: q.hint || '',
      ai_hint: q.ai_hint || ''
    }));

    if (filters.search) {
      const s = filters.search.toLowerCase().trim();
      questions = questions.filter(q =>
        q.question_text.toLowerCase().includes(s) ||
        q.approved_answer.toLowerCase().includes(s) ||
        String(q.id).includes(s)
      );
    }

    const total = count ?? questions.length;
    return {
      questions,
      total,
      pagination: {
        total,
        limit,
        offset,
        page: Math.floor(offset / limit) + 1,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        count: questions.length
      },
      isEdgeConnected: false
    };
  } catch (err) {
    return { questions: [], total: 0, isEdgeConnected: false, error: err.message };
  }
}

/**
 * Fetches lightweight question bank summary (category and point metadata)
 * for category health indicators and board sufficiency checks.
 * 
 * @param {Function} getToken
 * @returns {Promise<{ summary: Array<Object>, isEdgeConnected: boolean }>}
 */
export async function fetchQuestionBankSummary(getToken) {
  const edgeUrl = getEdgeFunctionUrl();

  if (edgeUrl) {
    try {
      const headers = await getAuthHeaders(getToken);
      const url = new URL(edgeUrl);
      url.searchParams.set('action', 'summary');

      const res = await fetch(url.toString(), {
        method: 'GET',
        headers,
      });

      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.summary)) {
          return { summary: json.summary, isEdgeConnected: true };
        }
      }
    } catch (e) {
      console.warn('Edge Function summary request failed, falling back to direct read:', e);
    }
  }

  // Fallback to direct public read
  try {
    const { data } = await supabase.from('questions').select('id, category, points');
    return { summary: data || [], isEdgeConnected: false };
  } catch {
    return { summary: [], isEdgeConnected: false };
  }
}

/**
 * Creates a single question via the secure Edge Function.
 */
export async function createAdminQuestion(questionData, getToken) {
  const edgeUrl = getEdgeFunctionUrl();
  if (!edgeUrl) {
    throw new Error('رابط Supabase Edge Function غير متوفر في متغيرات البيئة.');
  }

  const headers = await getAuthHeaders(getToken);
  if (!headers.Authorization) {
    throw new Error('يجب تسجيل الدخول بحساب المشرف المعتمد لإجراء هذه العملية.');
  }

  const res = await fetch(edgeUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(questionData),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || `فشل إنشاء السؤال (رمز الخطأ: ${res.status}).`);
  }

  return json;
}

/**
 * Updates an existing question via the secure Edge Function.
 */
export async function updateAdminQuestion(id, questionData, getToken) {
  const edgeUrl = getEdgeFunctionUrl();
  if (!edgeUrl) {
    throw new Error('رابط Supabase Edge Function غير متوفر في متغيرات البيئة.');
  }

  const headers = await getAuthHeaders(getToken);
  if (!headers.Authorization) {
    throw new Error('يجب تسجيل الدخول بحساب المشرف المعتمد لإجراء هذه العملية.');
  }

  const url = `${edgeUrl}?id=${encodeURIComponent(id)}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ...questionData, id }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || `فشل تحديث السؤال (رمز الخطأ: ${res.status}).`);
  }

  return json;
}

/**
 * Deletes a question via the secure Edge Function.
 */
export async function deleteAdminQuestion(id, getToken) {
  const edgeUrl = getEdgeFunctionUrl();
  if (!edgeUrl) {
    throw new Error('رابط Supabase Edge Function غير متوفر في متغيرات البيئة.');
  }

  const headers = await getAuthHeaders(getToken);
  if (!headers.Authorization) {
    throw new Error('يجب تسجيل الدخول بحساب المشرف المعتمد لإجراء هذه العملية.');
  }

  const url = `${edgeUrl}?id=${encodeURIComponent(id)}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers,
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || `فشل حذف السؤال (رمز الخطأ: ${res.status}).`);
  }

  return json;
}

/**
 * Imports a batch of pre-validated questions via the secure Edge Function.
 */
export async function importAdminQuestions(questionsArray, getToken) {
  const edgeUrl = getEdgeFunctionUrl();
  if (!edgeUrl) {
    throw new Error('رابط Supabase Edge Function غير متوفر في متغيرات البيئة.');
  }

  const headers = await getAuthHeaders(getToken);
  if (!headers.Authorization) {
    throw new Error('يجب تسجيل الدخول بحساب المشرف المعتمد لإجراء هذه العملية.');
  }

  const url = `${edgeUrl}?action=import`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ questions: questionsArray }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || `فشل استيراد الأسئلة (رمز الخطأ: ${res.status}).`);
  }

  return json;
}
