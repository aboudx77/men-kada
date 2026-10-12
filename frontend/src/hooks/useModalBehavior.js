import { useEffect } from 'react';

/**
 * Custom hook to manage modal accessibility, body scroll locking, and Escape key dismissal.
 * @param {boolean} isOpen - Whether the modal is currently open.
 * @param {Function} onClose - Callback invoked when user requests closing (e.g. Escape key).
 */
export function useModalBehavior(isOpen, onClose) {
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);
}

export default useModalBehavior;
