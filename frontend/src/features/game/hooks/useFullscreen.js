import { useState, useEffect, useCallback } from 'react';

/**
 * Custom hook to manage responsive fullscreen mode and mobile landscape hints.
 * Safely wraps standard and WebKit prefix APIs, orientation locking, and event cleanup.
 * 
 * @returns {Object} Fullscreen state, mobile hint state, and toggle controller
 */
export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLandscapeHint, setShowLandscapeHint] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    const checkPortraitMobile = () => {
      const isMobile = window.innerWidth <= 768;
      const isPortrait = window.innerHeight > window.innerWidth;
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isMobile && isPortrait && !isFs) {
        setShowLandscapeHint(true);
      } else {
        setShowLandscapeHint(false);
      }
    };

    checkPortraitMobile();
    window.addEventListener('resize', checkPortraitMobile);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', checkPortraitMobile);
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        const elem = document.documentElement;
        if (elem.requestFullscreen) {
          await elem.requestFullscreen();
        } else if (elem.webkitRequestFullscreen) {
          await elem.webkitRequestFullscreen();
        }
        setIsFullscreen(true);
        setShowLandscapeHint(false);

        // Try locking orientation to landscape if supported
        if (window.screen?.orientation?.lock) {
          window.screen.orientation.lock('landscape').catch(() => {
            // Orientation lock is ignored on unsupported environments
          });
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
        setIsFullscreen(false);
        if (window.screen?.orientation?.unlock) {
          window.screen.orientation.unlock();
        }
      }
    } catch (err) {
      console.warn('Fullscreen toggle:', err);
    }
  }, []);

  return {
    isFullscreen,
    showLandscapeHint,
    setShowLandscapeHint,
    toggleFullscreen: handleToggleFullscreen,
    handleToggleFullscreen // Alias for drop-in compatibility
  };
}

export default useFullscreen;
