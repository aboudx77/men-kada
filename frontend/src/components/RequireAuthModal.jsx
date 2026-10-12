import React, { useState } from 'react';
import { LogIn, X, CheckCircle2, UserCheck, ShieldCheck } from 'lucide-react';
import { useClerk } from '@clerk/clerk-react';
import useModalBehavior from '../hooks/useModalBehavior';

function ClerkSignInButton({ onClose }) {
  const clerk = useClerk();
  return (
    <button
      type="button"
      className="btn-start-game"
      style={{ width: '100%', margin: '0 0 10px', padding: '14px', fontSize: '1.15rem' }}
      onClick={() => {
        try {
          if (clerk && clerk.openSignIn) {
            clerk.openSignIn({});
            onClose();
          }
        } catch (e) {
          console.warn('Clerk sign in error, fallback available', e);
        }
      }}
    >
      <LogIn size={20} style={{ verticalAlign: 'middle', marginLeft: '8px' }} />
      تسجيل الدخول والمتابعة للعب
    </button>
  );
}

function RequireAuthModal({ 
  isOpen, 
  onClose, 
  hasClerk, 
  onLocalLogin, 
  onGuestContinue 
}) {
  const [guestName] = useState('');

  useModalBehavior(isOpen, onClose);

  // NEVER render if not open!
  if (!isOpen) return null;

  const handleGuestSubmit = (e) => {
    if (e) e.preventDefault();
    const finalName = guestName.trim() || 'ضيف التحدي';
    if (onLocalLogin) onLocalLogin(finalName);
    onClose();
    if (onGuestContinue) onGuestContinue(finalName);
  };

  return (
    <div 
      className="modal-overlay" 
      style={{ zIndex: 500 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div 
        className="modal-content" 
        style={{ maxWidth: '520px', padding: '36px 28px', textAlign: 'center', position: 'relative' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button (X) */}
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق النافذة"
          style={{
            position: 'absolute',
            top: '18px',
            left: '18px',
            background: '#f1f5f9',
            border: 'none',
            width: '36px',
            height: '36px',
            borderRadius: '50%',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#475569',
            transition: 'background-color 0.2s',
            zIndex: 10
          }}
        >
          <X size={20} />
        </button>

        <div style={{
          width: '64px',
          height: '64px',
          background: 'rgba(0, 122, 61, 0.1)',
          color: 'var(--syrian-green)',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 14px'
        }}>
          <ShieldCheck size={34} strokeWidth={2.2} />
        </div>

        <h3 style={{ fontSize: '1.65rem', fontWeight: 900, marginBottom: '8px', color: 'var(--syrian-black)' }}>
          أنت على بُعد خطوة من انطلاق التحدي!
        </h3>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.98rem', marginBottom: '20px', lineHeight: 1.6 }}>
          تم تجهيز الفئات والكروت بنجاح. يمكنك تسجيل الدخول لحفظ النتائج أو المتابعة كضيف للانطلاق فوراً إلى لوحة اللعب!
        </p>

        {/* Feature perks list */}
        <div style={{
          background: '#f8fafc',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '12px 18px',
          textAlign: 'right',
          marginBottom: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 700 }}>
            <CheckCircle2 size={17} color="var(--syrian-green)" />
            <span>حفظ نتائج وسجلات فوز الفريقين</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 700 }}>
            <CheckCircle2 size={17} color="var(--syrian-green)" />
            <span>تفعيل عداد الأسئلة التنازلي والكروت التكتيكية</span>
          </div>
        </div>

        {/* Action 1: Clerk Sign-In (if enabled) */}
        {hasClerk && (
          <ClerkSignInButton onClose={onClose} />
        )}

        {/* Action 2: Always Available Guest Play */}
        <button
          type="button"
          onClick={() => handleGuestSubmit(null)}
          style={{
            width: '100%',
            padding: '13px 20px',
            background: hasClerk ? '#f8fafc' : 'linear-gradient(135deg, #007a3d, #16a34a)',
            color: hasClerk ? '#1e293b' : '#ffffff',
            border: hasClerk ? '1.5px solid #cbd5e1' : 'none',
            borderRadius: 'var(--radius-pill)',
            fontWeight: 800,
            fontSize: '1.05rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            boxShadow: hasClerk ? 'none' : '0 4px 14px rgba(0, 122, 61, 0.3)',
            transition: 'transform 0.15s ease'
          }}
        >
          <UserCheck size={18} />
          <span>المتابعة كضيف واللعب فوراً</span>
        </button>
      </div>
    </div>
  );
}

export default RequireAuthModal;
