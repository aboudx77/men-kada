import React, { useState } from 'react';
import { X, ShieldCheck, FileText, Scale, Info, CheckCircle2 } from 'lucide-react';
import useModalBehavior from '../hooks/useModalBehavior';

export function LegalModal({ isOpen, onClose, initialTab = 'terms' }) {
  const [activeTab, setActiveTab] = useState(initialTab);

  useModalBehavior(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div 
      className="modal-overlay" 
      onClick={onClose}
      style={{ zIndex: 350 }}
      role="dialog"
      aria-modal="true"
      aria-label="السياسات والبنود القانونية - مين قدا"
    >
      <div 
        className="modal-content legal-modal-container" 
        onClick={(e) => e.stopPropagation()}
        style={{ 
          maxWidth: '740px', 
          width: '92%', 
          maxHeight: '88vh', 
          display: 'flex', 
          flexDirection: 'column', 
          padding: '28px 28px 24px',
          borderRadius: '24px',
          background: '#ffffff',
          boxShadow: '0 25px 60px rgba(0, 0, 0, 0.35)',
          direction: 'rtl'
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #f1f5f9', paddingBottom: '16px' }}>
          {/* Tabs */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`legal-tab-btn ${activeTab === 'terms' ? 'active' : ''}`}
              onClick={() => setActiveTab('terms')}
            >
              <FileText size={16} />
              <span>شروط الاستخدام</span>
            </button>
            <button
              type="button"
              className={`legal-tab-btn ${activeTab === 'privacy' ? 'active' : ''}`}
              onClick={() => setActiveTab('privacy')}
            >
              <ShieldCheck size={16} />
              <span>سياسة الخصوصية</span>
            </button>
            <button
              type="button"
              className={`legal-tab-btn ${activeTab === 'disclaimer' ? 'active' : ''}`}
              onClick={() => setActiveTab('disclaimer')}
            >
              <Scale size={16} />
              <span>إخلاء المسؤولية</span>
            </button>
            <button
              type="button"
              className={`legal-tab-btn ${activeTab === 'about' ? 'active' : ''}`}
              onClick={() => setActiveTab('about')}
            >
              <Info size={16} />
              <span>عن المنصة</span>
            </button>
          </div>

          <button 
            type="button" 
            onClick={onClose} 
            className="modal-close-btn"
            style={{ 
              background: '#f1f5f9', 
              border: 'none', 
              borderRadius: '50%', 
              width: '36px', 
              height: '36px', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              cursor: 'pointer',
              color: '#64748b',
              transition: 'all 0.2s'
            }}
            aria-label="إغلاق النافذة"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div style={{ overflowY: 'auto', flex: 1, paddingRight: '4px', paddingLeft: '4px' }}>
          {activeTab === 'terms' && (
            <div className="legal-section-content">
              <h3 style={{ fontSize: '1.25rem', color: '#0f172a', fontWeight: 800, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={20} color="#007a3d" />
                شروط استخدام منصة «مين قدا»
              </h3>
              <p style={{ color: '#475569', fontSize: '0.96rem', lineHeight: '1.7', marginBottom: '16px' }}>
                مرحباً بك في منصة <strong>«مين قدا»</strong>. باستخدامك للمنصة، فإنك توافق على الالتزام بالشروط والبنود التالية:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#007a3d" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>١. الاستخدام العادل والتنافس الشريف:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      المنصة مُقدمة للترفيه الثقافي العائلي والشبابي. يُرجى احترام المنافسين والالتزام بالروح الرياضية النزيهة أثناء جولات اللعب واستخدام وسائل المساعدة.
                    </p>
                  </div>
                </div>

                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#007a3d" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>٢. حقوق الملكية الفكرية:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      جميع الشعارات، التصاميم، الرسوم المتجهة، وبنك الأسئلة الأصلي المكتوب باللهجة والتراث السوري هي ملكية فكرية خاصة للمنصة ولا يُسمح باستنساخها لأغراض تجارية دون إذن مسبق.
                    </p>
                  </div>
                </div>

                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#007a3d" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>٣. التعديل وتطوير المنصة:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      يحتفظ فريق العمل بالحق في تطوير المنظومة، إضافة فئات ومستويات جديدة، وتحديث الأسئلة والأنظمة التكتيكية دورياً لضمان أفضل تجربة لعب.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="legal-section-content">
              <h3 style={{ fontSize: '1.25rem', color: '#0f172a', fontWeight: 800, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={20} color="#0284c7" />
                سياسة الخصوصية وحماية البيانات
              </h3>
              <p style={{ color: '#475569', fontSize: '0.96rem', lineHeight: '1.7', marginBottom: '16px' }}>
                نحن في <strong>«مين قدا»</strong> نولي خصوصية بياناتك اهتماماً فائقاً، ونلتزم بأعلى معايير الأمان الرقمي:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#0284c7" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>١. البيانات التي نجمعها:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      يقتصر جمع البيانات على الاسم والبريد الإلكتروني في حال تسجيل الدخول لحفظ تقدم المباريات والنتائج القياسية، دون أي وصول لبياناتك الخاصة.
                    </p>
                  </div>
                </div>

                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#0284c7" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>٢. عدم مشاركة البيانات:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      نؤكد بشكل قاطع عدم بيع أو تأجير أو مشاركة أي بيانات شخصية مع أي جهات خارجية أو معلنين بأي شكل من الأشكال.
                    </p>
                  </div>
                </div>

                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#0284c7" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>٣. التخزين المحلي وأمان الاتصال:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      يتم حفظ جلسات اللعب غير المتزامنة محلياً في متصفحك عبر التخزين المؤقت، ويتم تأمين كافة الاتصالات بقواعد البيانات عبر بروتوكولات تشفير آمنة.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'disclaimer' && (
            <div className="legal-section-content">
              <h3 style={{ fontSize: '1.25rem', color: '#0f172a', fontWeight: 800, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Scale size={20} color="#d97706" />
                إخلاء المسؤولية الثقافي والترفيهي
              </h3>
              <p style={{ color: '#475569', fontSize: '0.96rem', lineHeight: '1.7', marginBottom: '16px' }}>
                توضيحات هامة بشأن محتوى الأسئلة والإجابات المعتمدة في اللعبة:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#d97706" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>١. دقة المعلومات والمصادر:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      تم إعداد أسئلة اللعبة بناءً على مراجع توثيقية سورية في التاريخ، الجغرافيا، الأدب، الأمثال الشعبية، والدراما السورية، مع مراجعة دقيقة لسلامة وصحة كل معلومة.
                    </p>
                  </div>
                </div>

                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#d97706" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>٢. الغرض التثقيفي والترفيهي:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      المنصة تهدف لنشر الوعي بالتراث الثري لمختلف المحافظات والبيئات السورية وإدخال البهجة، ولا تمثل بأي حال جهة توثيق أكاديمي رسمي ملزم.
                    </p>
                  </div>
                </div>

                <div className="legal-card-point">
                  <div className="legal-point-icon"><CheckCircle2 size={18} color="#d97706" /></div>
                  <div>
                    <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '4px' }}>٣. الإبلاغ والتصويب:</h4>
                    <p style={{ color: '#64748b', fontSize: '0.92rem', lineHeight: '1.6' }}>
                      إذا لاحظت أي خطأ مطبعي أو معلومة تحتمل وجهات نظر متعددة في صياغة الإجابة، يسعدنا تواصلك معنا لتصحيحها فوراً في بنك الأسئلة.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'about' && (
            <div className="legal-section-content">
              <h3 style={{ fontSize: '1.25rem', color: '#0f172a', fontWeight: 800, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Info size={20} color="#6366f1" />
                عن منصة «مين قدا»
              </h3>
              <p style={{ color: '#475569', fontSize: '0.96rem', lineHeight: '1.7', marginBottom: '16px' }}>
                <strong>«مين قدا»</strong> هي المبادرة الرقمية السورية الأولى المخصصة لألعاب الأسئلة والتحديات التنافسية الجماعية، مستوحاة من أعرق البرامج التلفزيونية مثل برنامج <em>سين جيم</em>، بأسلوب تفاعلي عصري.
              </p>

              <div style={{ background: '#f8fafc', padding: '16px 20px', borderRadius: '16px', border: '1px solid #e2e8f0', marginBottom: '14px' }}>
                <h4 style={{ fontWeight: 800, color: '#1e293b', marginBottom: '6px' }}>🎯 رسالتنا وهدفنا:</h4>
                <p style={{ color: '#64748b', fontSize: '0.93rem', lineHeight: '1.65' }}>
                  إحياء الذاكرة والتراث والهوية السورية الأصيلة من خلال التنافس الذكي واللحظات الممتعة بين الأصدقاء والعائلات في سهراتهم وجلساتهم.
                </p>
              </div>

              <div style={{ background: '#f0fdf4', padding: '16px 20px', borderRadius: '16px', border: '1px solid #bbf7d0' }}>
                <h4 style={{ fontWeight: 800, color: '#166534', marginBottom: '6px' }}>🇸🇾 أصالة من كل المحافظات:</h4>
                <p style={{ color: '#15803d', fontSize: '0.93rem', lineHeight: '1.65' }}>
                  تضم اللعبة فئات تشمل دمشق، حلب، حمص، حماة، اللاذقية، طرطوس، السويداء، درعا، دير الزور، الرقة، الحسكة، وإدلب والقنيطرة، لتعكس فسيفساء التراث السوري العظيم.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Close Button */}
        <div style={{ marginTop: '20px', paddingTop: '14px', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'flex-end' }}>
          <button 
            type="button" 
            onClick={onClose} 
            className="hero-start-btn" 
            style={{ padding: '10px 28px', fontSize: '0.95rem' }}
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}

export default LegalModal;
