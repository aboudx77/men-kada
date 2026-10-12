import React from 'react';
import { X, CheckCircle2, Lock, ArrowLeft, Layers, Bookmark } from 'lucide-react';
import CategoryIllustration from './CategoryIllustration';
import useModalBehavior from '../hooks/useModalBehavior';

function CategoryDetailModal({ category, isOpen, onClose, onStartGame }) {
  useModalBehavior(isOpen, onClose);

  if (!isOpen || !category) return null;

  const isLocked = !!category.locked;

  return (
    <div 
      className="modal-overlay" 
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`تفاصيل فئة ${category.title}`}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(5px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        animation: 'fadeIn 0.2s ease-out'
      }}
    >
      <div 
        className="modal-box" 
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '24px',
          maxWidth: '520px',
          width: '100%',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          direction: 'rtl',
          border: '1px solid rgba(226, 232, 240, 0.8)',
          animation: 'slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
        }}
      >
        {/* Header with Category Color & Icon */}
        <div style={{
          backgroundColor: category.bg || '#f8fafc',
          borderBottom: '2px solid rgba(0,0,0,0.06)',
          padding: '28px 24px 20px',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center'
        }}>
          {/* Close button */}
          <button
            onClick={onClose}
            aria-label="إغلاق النافذة"
            style={{
              position: 'absolute',
              top: '16px',
              left: '16px',
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '50%',
              width: '36px',
              height: '36px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#64748b',
              boxShadow: '0 2px 5px rgba(0,0,0,0.06)'
            }}
          >
            <X size={18} />
          </button>

          {/* Big Illustration / Image */}
          <div style={{
            width: '100px',
            height: '100px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.12))'
          }}>
            <CategoryIllustration id={category.id} title={category.title} />
          </div>

          {/* Category Title */}
          <h2 style={{
            fontSize: '1.65rem',
            fontWeight: 900,
            color: '#0f172a',
            margin: '0 0 6px'
          }}>
            {category.title}
          </h2>

          {/* Status & Tag Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <span style={{
              background: category.color,
              color: '#ffffff',
              padding: '4px 14px',
              borderRadius: '999px',
              fontSize: '0.85rem',
              fontWeight: 800
            }}>
              {category.tag}
            </span>

            {isLocked ? (
              <span style={{
                background: '#0f172a',
                color: 'var(--syrian-gold)',
                border: '1px solid var(--syrian-gold)',
                padding: '4px 12px',
                borderRadius: '999px',
                fontSize: '0.85rem',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}>
                <Lock size={13} />
                قريباً في التحديث القادم
              </span>
            ) : (
              <span style={{
                background: '#dcfce7',
                color: '#15803d',
                padding: '4px 12px',
                borderRadius: '999px',
                fontSize: '0.85rem',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}>
                <CheckCircle2 size={13} />
                متاحة للعب الآن
              </span>
            )}
          </div>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '24px 28px' }}>
          {/* Detailed description */}
          <div style={{ marginBottom: '22px' }}>
            <h4 style={{
              fontSize: '0.95rem',
              fontWeight: 800,
              color: '#64748b',
              marginBottom: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}>
              <Bookmark size={16} color={category.color} />
              نبذة عن الفئة:
            </h4>
            <p style={{
              fontSize: '1.05rem',
              lineHeight: 1.65,
              color: '#334155',
              fontWeight: 600,
              margin: 0
            }}>
              {category.longDesc || category.desc}
            </p>
          </div>

          {/* Sample Topics / Highlights */}
          {category.examples && category.examples.length > 0 && (
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '16px',
              padding: '16px 20px',
              marginBottom: '22px'
            }}>
              <h5 style={{
                fontSize: '0.9rem',
                fontWeight: 800,
                color: '#475569',
                margin: '0 0 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}>
                <Layers size={15} color={category.color} />
                أبرز محاور هذه الفئة:
              </h5>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {category.examples.map((ex, i) => (
                  <span
                    key={i}
                    style={{
                      background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      color: '#1e293b',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      padding: '4px 12px',
                      borderRadius: '8px'
                    }}
                  >
                    • {ex}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
            {!isLocked ? (
              <>
                <button
                  onClick={() => {
                    onClose();
                    if (onStartGame) onStartGame();
                  }}
                  style={{
                    flex: 1,
                    background: 'var(--syrian-green)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '999px',
                    padding: '12px 20px',
                    fontSize: '1.05rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 4px 12px rgba(0, 122, 61, 0.25)'
                  }}
                >
                  <span>ابدأ اللعب الآن</span>
                  <ArrowLeft size={18} />
                </button>
                <button
                  onClick={onClose}
                  style={{
                    background: '#f1f5f9',
                    color: '#475569',
                    border: 'none',
                    borderRadius: '999px',
                    padding: '12px 22px',
                    fontSize: '1rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  إغلاق
                </button>
              </>
            ) : (
              <button
                onClick={onClose}
                style={{
                  width: '100%',
                  background: '#f1f5f9',
                  color: '#334155',
                  border: '1px solid #cbd5e1',
                  borderRadius: '999px',
                  padding: '12px 20px',
                  fontSize: '1rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                فهمت ذلك، إغلاق
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default CategoryDetailModal;
