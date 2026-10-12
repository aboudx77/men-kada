import React from 'react';

/**
 * TacticalCardIcon
 * Inspired directly by Seen Jeem's clean, minimalist, high-contrast flat iconography.
 * Monochromatic silhouette matching the card's accent color on a pure white circle.
 */
export function TacticalCardIcon({ id, size = 38, color = 'currentColor', className = '' }) {
  const iconSize = typeof size === 'number' ? `${size}px` : size;

  switch (id) {
    // 1. اتصل بصديق (Call a Friend) - Solid phone handset like in Seen Jeem
    case 'expert':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Classic curved telephone handset */}
          <path d="M10.8 7.5 C10.1 7.5 9.4 7.8 8.9 8.4 L6.8 10.8 C5.8 12 5.5 13.8 6.2 15.3 C8.2 19.5 11.5 24.2 16.5 29 C21.4 33.9 26.2 37.1 30.4 39 C31.9 39.7 33.6 39.4 34.8 38.3 L37.2 36.1 C38.3 35.1 38.3 33.4 37.3 32.3 L31.8 26.5 C30.8 25.5 29.2 25.4 28.1 26.3 L25.6 28.2 C24.9 28.7 24 28.7 23.3 28.2 C20.3 26.1 17.5 23.3 15.3 20.3 C14.8 19.6 14.8 18.7 15.3 18 L17.3 15.4 C18.3 14.2 18.2 12.6 17.1 11.6 L12.7 6.4 C12.2 5.8 11.5 5.5 10.8 7.5 Z" />
        </svg>
      );

    // 2. الفخ (The Trap) - Seen Jeem's iconic round bomb with fuse
    case 'trap':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Round bomb body */}
          <circle cx="19" cy="22" r="14" />
          {/* Neck / collar */}
          <rect x="23" y="9.5" width="5.5" height="4" rx="1.5" transform="rotate(40 25.5 11.5)" />
          {/* Fuse */}
          <path d="M28 8.5 C31 6.5 33 6.8 35 5" stroke={color} strokeWidth="2.8" strokeLinecap="round" fill="none" />
          {/* Spark dots */}
          <circle cx="36.5" cy="4" r="1.5" />
          <circle cx="38" cy="7" r="1.2" />
          {/* Subtle curved inner smile / shine in white */}
          <path d="M14 22 C14 25.5 17 28.5 21 28.5" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
        </svg>
      );

    // 3. تبديل السؤال (Swap Question) - Seen Jeem's "الحفرة" curved reciprocal arrows
    case 'swap':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Left Arrow curving down to up */}
          <path d="M16 14 L16 28 C16 30 14 31 12 31 L11 31" stroke={color} strokeWidth="4" strokeLinecap="round" fill="none" />
          <polygon points="16,6 9,15 23,15" />
          {/* Right Arrow curving up to down */}
          <path d="M24 26 L24 12 C24 10 26 9 28 9 L29 9" stroke={color} strokeWidth="4" strokeLinecap="round" fill="none" />
          <polygon points="24,34 17,25 31,25" />
        </svg>
      );

    // 4. دبل النقاط (Double Points) - Clean, bold, iconic "×2" multiplier
    case 'double':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          stroke={color}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Multiplication cross "×" */}
          <line x1="8" y1="16.5" x2="16" y2="24.5" stroke={color} strokeWidth="4.2" strokeLinecap="round" />
          <line x1="16" y1="16.5" x2="8" y2="24.5" stroke={color} strokeWidth="4.2" strokeLinecap="round" />
          {/* Bold modern numeral "2" */}
          <path 
            d="M 22 13.5 C 22 10 25 8 28.5 8 C 32 8 34.5 10.5 34.5 14 C 34.5 18 31 21.5 23 30.5 L 35 30.5" 
            stroke={color} 
            strokeWidth="4.6" 
            strokeLinecap="round" 
            strokeLinejoin="round" 
          />
        </svg>
      );

    // 5. درع الحماية (Shield of Protection) - Clean solid heraldic shield
    case 'shield':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Solid bold shield */}
          <path d="M20 5 C28 8.5 33 9.5 33 18 C33 27.5 27 34 20 37 C13 34 7 27.5 7 18 C7 9.5 12 8.5 20 5 Z" />
          {/* Clean inner white checkmark */}
          <path d="M15 19 L18.5 22.5 L25 16" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );

    // 6. سرقة السؤال (Steal Question) - Bold solid lightning bolt
    case 'steal':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Bold geometric lightning bolt */}
          <polygon points="23,4 10,21 19,21 15,36 30,17 21,17" />
        </svg>
      );

    // 7. تجميد الخصم (Freeze Opponent) - Bold crystalline ice snowflake
    case 'freeze':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          stroke={color}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Vertical axis */}
          <line x1="20" y1="6" x2="20" y2="34" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
          {/* Diagonal axes */}
          <line x1="7.8" y1="13" x2="32.2" y2="27" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
          <line x1="7.8" y1="27" x2="32.2" y2="13" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
          {/* Outer circle tips */}
          <circle cx="20" cy="6" r="2.5" />
          <circle cx="20" cy="34" r="2.5" />
          <circle cx="7.8" cy="13" r="2.5" />
          <circle cx="32.2" cy="27" r="2.5" />
          <circle cx="7.8" cy="27" r="2.5" />
          <circle cx="32.2" cy="13" r="2.5" />
          {/* Center core */}
          <circle cx="20" cy="20" r="4.5" fill="#ffffff" stroke={color} strokeWidth="2.5" />
        </svg>
      );

    // 8. اسأل الـAi (Ask AI) - Friendly clean robot head
    case 'ai':
      return (
        <svg 
          viewBox="0 0 40 40" 
          width={iconSize} 
          height={iconSize} 
          className={`tactical-vector-icon ${className}`}
          fill={color}
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Antenna */}
          <line x1="20" y1="6" x2="20" y2="10" stroke={color} strokeWidth="3" strokeLinecap="round" />
          <circle cx="20" cy="5" r="2.5" />
          {/* Head */}
          <rect x="8" y="10" width="24" height="20" rx="6" />
          {/* Ears */}
          <rect x="5" y="17" width="3" height="6" rx="1.5" />
          <rect x="32" y="17" width="3" height="6" rx="1.5" />
          {/* Eyes in white */}
          <circle cx="15" cy="19" r="3" fill="#ffffff" />
          <circle cx="25" cy="19" r="3" fill="#ffffff" />
          {/* Smile in white */}
          <path d="M16 24 C17.5 26 22.5 26 24 24" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 40 40" width={iconSize} height={iconSize} className={className} fill={color}>
          <circle cx="20" cy="20" r="14" />
        </svg>
      );
  }
}

export default TacticalCardIcon;
