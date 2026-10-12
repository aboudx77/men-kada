import React, { useState } from 'react';
import { X, BookOpen, Sparkles } from 'lucide-react';
import TacticalCardIcon from './TacticalCardIcon';
import { TACTICAL_CARDS } from '../data/categories';
import useModalBehavior from '../hooks/useModalBehavior';

function InfoModal({ isOpen, onClose, initialTab = 'rules' }) {
  const [tab, setTab] = useState(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);

  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }

  useModalBehavior(isOpen, onClose);

  if (!isOpen) return null;

  const cardsList = TACTICAL_CARDS;

  return (
    <div 
      className="modal-overlay" 
      onClick={onClose}
      style={{ zIndex: 300 }}
      role="dialog"
      aria-modal="true"
      aria-label="قواعد ووسائل مساعدة مسابقة مين قدا"
    >
      <div 
        className="modal-content" 
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '780px', padding: '32px' }}
      >
        {/* Header Tabs */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              onClick={() => setTab('rules')}
              style={{
                background: tab === 'rules' ? 'var(--syrian-green)' : '#f1f5f9',
                color: tab === 'rules' ? 'white' : 'var(--text-main)',
                border: 'none',
                padding: '8px 20px',
                borderRadius: 'var(--radius-pill)',
                fontWeight: 800,
                cursor: 'pointer',
                fontSize: '1rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <BookOpen size={16} />
              <span>طريقة وقوانين اللعب</span>
            </button>
            <button
              onClick={() => setTab('cards')}
              style={{
                background: tab === 'cards' ? 'var(--syrian-green)' : '#f1f5f9',
                color: tab === 'cards' ? 'white' : 'var(--text-main)',
                border: 'none',
                padding: '8px 20px',
                borderRadius: 'var(--radius-pill)',
                fontWeight: 800,
                cursor: 'pointer',
                fontSize: '1rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <Sparkles size={16} />
              <span>شرح الكروت التكتيكية الـ ٨</span>
            </button>
          </div>

          <button
            onClick={onClose}
            aria-label="إغلاق النافذة"
            style={{
              background: '#f1f5f9',
              border: 'none',
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer'
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Tab 1: Rules */}
        {tab === 'rules' && (
          <div>
            <h3 style={{ fontSize: '1.6rem', fontWeight: 900, marginBottom: '16px', color: 'var(--syrian-black)' }}>
              قواعد مسابقة «مين قدا» السورية
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <h4 style={{ color: 'var(--syrian-green)', fontWeight: 800, marginBottom: '6px' }}>١. نظام الفرق والأدوار:</h4>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
                  يتنافس فريقان (الفريق الأول باللون الأخضر والفريق الثاني باللون الأحمر). يتناوب الفريقان على اختيار الأسئلة من اللوحة.
                </p>
              </div>

              <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <h4 style={{ color: 'var(--syrian-gold)', fontWeight: 800, marginBottom: '6px' }}>٢. الفئات والنقاط (Jeopardy Style):</h4>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
                  تتضمن اللوحة ٦ فئات سورية نشطة، ولكل فئة ٣ مستويات صعوبة: ٢٠٠ نقطة (سهل)، ٤٠٠ نقطة (متوسط)، ٨٠٠ نقطة (تحدي كبار).
                </p>
              </div>

              <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <h4 style={{ color: 'var(--syrian-red)', fontWeight: 800, marginBottom: '6px' }}>٣. وقت الإجابة والسرقة:</h4>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
                  لدى الفريق ٣٠ ثانية للإجابة. الإجابة الصحيحة تمنح النقاط كاملة، بينما الإجابة الخاطئة تُتيح للخصم فرصة السرقة أو يتم خصم النقاط.
                </p>
              </div>

              <div style={{ background: '#f8fafc', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                <h4 style={{ color: '#6366f1', fontWeight: 800, marginBottom: '6px' }}>٤. وسائل المساعدة الاستراتيجية:</h4>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
                  يملك كل فريق ٣ وسائل مساعدة تم اختيارها مسبقاً، يمكن تفعيلها لقلب الموازين!
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Cards */}
        {tab === 'cards' && (
          <div>
            <h3 style={{ fontSize: '1.6rem', fontWeight: 900, marginBottom: '16px', color: 'var(--syrian-black)' }}>
              دليل الكروت التكتيكية الـ ٨
            </h3>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '20px', fontSize: '0.95rem' }}>
              كل كارت يمنح الفريق ميزة استراتيجية حاسمة أثناء السؤال:
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}>
              {cardsList.map((c) => (
                <div key={c.id} style={{
                  background: '#f8fafc',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '16px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px'
                }}>
                  <div style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '50%',
                    background: `${c.color}15`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <TacticalCardIcon id={c.id} size={28} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1.1rem', fontWeight: 800, color: c.color, marginBottom: '4px' }}>
                      {c.name}
                    </h4>
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      {c.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default InfoModal;
