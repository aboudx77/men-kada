import React from 'react';
import { AlertTriangle, LogOut, X } from 'lucide-react';
import useModalBehavior from '../hooks/useModalBehavior';

export function ConfirmModal({
  isOpen,
  title = 'تأكيد الخروج',
  message = 'هل أنت متأكد من مغادرة المباراة؟ سيتم فقدان تقدم الجولة الحالية.',
  confirmText = 'تأكيد الخروج',
  cancelText = 'إلغاء والعودة للعب',
  isDanger = true,
  onConfirm,
  onCancel
}) {
  useModalBehavior(isOpen, onCancel);

  if (!isOpen) return null;

  return (
    <div 
      className="confirm-dialog-overlay"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div 
        className="confirm-dialog-card"
        onClick={(e) => e.stopPropagation()}
      >
        <button 
          type="button" 
          className="confirm-dialog-close" 
          onClick={onCancel}
          aria-label="إغلاق النافذة"
        >
          <X size={18} />
        </button>

        <div className="confirm-dialog-icon-wrapper">
          <AlertTriangle size={36} className="confirm-icon-warning" />
        </div>

        <h3 id="confirm-dialog-title" className="confirm-dialog-title">
          {title}
        </h3>

        <p className="confirm-dialog-message">
          {message}
        </p>

        <div className="confirm-dialog-actions">
          <button
            type="button"
            className={`confirm-btn-primary ${isDanger ? 'danger' : 'success'}`}
            onClick={onConfirm}
          >
            <LogOut size={16} />
            <span>{confirmText}</span>
          </button>

          <button
            type="button"
            className="confirm-btn-secondary"
            onClick={onCancel}
          >
            {cancelText}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmModal;
