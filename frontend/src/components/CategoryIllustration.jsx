import React from 'react';

// Imported Custom Category Images from assets/categories (Optimized WebP)
import spacetoonImg from '../assets/categories/سبيستون.webp';
import dramaImg from '../assets/categories/دراما.webp';
import dialectsImg from '../assets/categories/لهجات.webp';
import celebritiesImg from '../assets/categories/مشاهير.webp';
import landmarksImg from '../assets/categories/معالم.webp';
import kitchenImg from '../assets/categories/مطبخ سورية.webp';

export function CategoryIllustration({ id, title }) {
  // If a custom image exists for this category, display it cleanly as a sticker/illustration
  const categoryImages = {
    'سبيستون وجيل الطيبين': spacetoonImg,
    'سبيستون': spacetoonImg,

    'دراما وتلفزيون سوري': dramaImg,
    'دراما سورية': dramaImg,

    'أمثال ومصطلحات محكية': dialectsImg,
    'أمثال شعبية': dialectsImg,

    'مشاهير وشخصيات سورية': celebritiesImg,
    'مشاهير سوريا': celebritiesImg,

    'جغرافيا ومعالم وآثار': landmarksImg,
    'معالم وآثار': landmarksImg,
    'معالم وجغرافيا سورية': landmarksImg,

    'مطبخ ونَفَس أكل': kitchenImg,
    'المطبخ السوري': kitchenImg,
    'مطبخ': kitchenImg
  };

  const matchedImage = categoryImages[id] || categoryImages[title];

  if (matchedImage) {
    return (
      <img
        src={matchedImage}
        alt={title || id}
        className="category-custom-illustration"
        decoding="async"
      />
    );
  }

  // Fallback to custom vector SVGs if no image is available
  switch (id) {
    case 'سبيستون وجيل الطيبين':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Spacetoon planet ring backdrop */}
          <ellipse cx="80" cy="75" rx="68" ry="24" fill="#fed7aa" stroke="#0f172a" strokeWidth="3" transform="rotate(-18 80 75)" opacity="0.8" />
          
          {/* Conan / Space boy character head */}
          {/* Hair back */}
          <path d="M42 65 C38 40 55 25 80 24 C108 23 125 40 120 68 C128 65 132 55 135 60 C138 68 130 78 122 80 C116 100 95 106 80 106 C65 106 44 98 40 78 C32 75 28 65 34 58 C38 52 42 60 42 65 Z" fill="#1e1b4b" stroke="#0f172a" strokeWidth="3.5" />
          
          {/* Face */}
          <path d="M48 62 C48 88 62 104 80 104 C98 104 112 88 112 62 C112 44 98 42 80 42 C62 42 48 44 48 62 Z" fill="#fcd34d" stroke="#0f172a" strokeWidth="3.5" />
          
          {/* Hair bangs spikes */}
          <path d="M50 48 L62 62 L66 48 L80 66 L90 48 L102 64 L110 50 L115 65" fill="#1e1b4b" stroke="#0f172a" strokeWidth="3" linejoin="round" />
          <path d="M78 24 L85 10 L94 25" fill="#1e1b4b" stroke="#0f172a" strokeWidth="3" />

          {/* Glasses */}
          <circle cx="65" cy="68" r="15" fill="#ffffff" stroke="#0f172a" strokeWidth="4" />
          <circle cx="95" cy="68" r="15" fill="#ffffff" stroke="#0f172a" strokeWidth="4" />
          <line x1="80" y1="68" x2="80" y2="68" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
          <path d="M76 68 Q80 66 84 68" stroke="#0f172a" strokeWidth="4" fill="none" />
          {/* Eyes inside glasses */}
          <circle cx="67" cy="68" r="5" fill="#0f172a" />
          <circle cx="93" cy="68" r="5" fill="#0f172a" />
          <circle cx="69" cy="66" r="1.5" fill="#ffffff" />
          <circle cx="95" cy="66" r="1.5" fill="#ffffff" />

          {/* Nose & Smile */}
          <path d="M80 77 L78 81 L82 81" stroke="#0f172a" strokeWidth="2.5" fill="none" />
          <path d="M73 89 Q80 95 87 89" stroke="#0f172a" strokeWidth="3" fill="none" strokeLinecap="round" />

          {/* Suit & Red Bowtie */}
          <path d="M50 104 L40 145 L120 145 L110 104 Z" fill="#2563eb" stroke="#0f172a" strokeWidth="3.5" />
          <path d="M68 104 L80 120 L92 104 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
          {/* Bowtie */}
          <path d="M72 114 L62 108 L62 122 L72 116 Z" fill="#dc2626" stroke="#0f172a" strokeWidth="2.5" />
          <path d="M88 114 L98 108 L98 122 L88 116 Z" fill="#dc2626" stroke="#0f172a" strokeWidth="2.5" />
          <circle cx="80" cy="115" r="4" fill="#b91c1c" stroke="#0f172a" strokeWidth="2" />

          {/* Spacetoon Banner Badge */}
          <rect x="22" y="124" width="116" height="26" rx="8" fill="#fbbf24" stroke="#0f172a" strokeWidth="3.5" />
          <text x="80" y="142" textAnchor="middle" fill="#0f172a" fontWeight="900" fontSize="13" fontFamily="sans-serif" letterSpacing="1">
            SPACE TOON
          </text>
        </svg>
      );

    case 'دراما وتلفزيون سوري':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Antennas */}
          <line x1="55" y1="20" x2="72" y2="42" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
          <line x1="105" y1="20" x2="88" y2="42" stroke="#0f172a" strokeWidth="4" strokeLinecap="round" />
          <circle cx="53" cy="18" r="4" fill="#dc2626" stroke="#0f172a" strokeWidth="2.5" />
          <circle cx="107" cy="18" r="4" fill="#dc2626" stroke="#0f172a" strokeWidth="2.5" />

          {/* TV Outer Case */}
          <rect x="22" y="40" width="116" height="88" rx="16" fill="#ea580c" stroke="#0f172a" strokeWidth="4" />
          {/* TV Screen */}
          <rect x="30" y="48" width="76" height="72" rx="10" fill="#fef08a" stroke="#0f172a" strokeWidth="3.5" />

          {/* Inside Screen: Red Tarboosh (Fez) & Mustache */}
          <path d="M50 78 L56 58 L80 58 L86 78 Z" fill="#b91c1c" stroke="#0f172a" strokeWidth="3" />
          <ellipse cx="68" cy="78" rx="19" ry="5" fill="#dc2626" stroke="#0f172a" strokeWidth="2.5" />
          {/* Black tassel */}
          <path d="M68 58 Q85 64 88 74" stroke="#0f172a" strokeWidth="2.5" fill="none" />
          <circle cx="89" cy="75" r="2.5" fill="#0f172a" />
          {/* Big classic Syrian mustache */}
          <path d="M54 94 Q62 90 68 96 Q74 90 82 94 Q76 102 68 98 Q60 102 54 94 Z" fill="#0f172a" stroke="#0f172a" strokeWidth="1.5" />

          {/* TV Knobs & Speaker */}
          <circle cx="120" cy="62" r="7" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
          <circle cx="120" cy="80" r="7" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
          <line x1="114" y1="98" x2="126" y2="98" stroke="#0f172a" strokeWidth="3" strokeLinecap="round" />
          <line x1="114" y1="106" x2="126" y2="106" stroke="#0f172a" strokeWidth="3" strokeLinecap="round" />

          {/* Drama Clapperboard at bottom */}
          <rect x="35" y="118" width="90" height="26" rx="6" fill="#1e293b" stroke="#0f172a" strokeWidth="3.5" />
          <path d="M42 120 L50 128 M58 120 L66 128 M74 120 L82 128 M90 120 L98 128 M106 120 L114 128" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case 'مطبخ ونَفَس أكل':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Steam puffs */}
          <path d="M60 30 Q54 20 62 12" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" fill="none" />
          <path d="M80 26 Q74 16 82 8" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          <path d="M100 30 Q94 20 102 12" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" fill="none" />

          {/* Big Syrian Pottery / Clay Cooking Pot (فخارة) */}
          {/* Pot handles */}
          <circle cx="28" cy="76" r="10" fill="none" stroke="#0f172a" strokeWidth="4" />
          <circle cx="132" cy="76" r="10" fill="none" stroke="#0f172a" strokeWidth="4" />

          {/* Pot body */}
          <path d="M34 65 Q30 115 54 126 Q80 134 106 126 Q130 115 126 65 Z" fill="#ea580c" stroke="#0f172a" strokeWidth="4" />
          {/* Clay pot rim */}
          <ellipse cx="80" cy="65" rx="46" ry="12" fill="#c2410c" stroke="#0f172a" strokeWidth="4" />
          {/* Food inside */}
          <ellipse cx="80" cy="65" rx="40" ry="9" fill="#facc15" stroke="#0f172a" strokeWidth="2.5" />
          {/* Pine nuts / Garnish on top */}
          <circle cx="68" cy="64" r="3" fill="#78350f" />
          <circle cx="78" cy="66" r="3.5" fill="#78350f" />
          <circle cx="92" cy="63" r="3" fill="#78350f" />
          <ellipse cx="80" cy="62" rx="4" ry="2" fill="#15803d" />

          {/* Syrian Kibbeh (كبة حلبية) in foreground */}
          <path d="M92 110 Q120 102 135 116 Q122 134 92 128 Q78 120 92 110 Z" fill="#b45309" stroke="#0f172a" strokeWidth="3.5" />
          <path d="M96 114 Q114 110 126 118" stroke="#78350f" strokeWidth="2" fill="none" strokeLinecap="round" />

          {/* Damascus Garlic / Lemon slice */}
          <circle cx="48" cy="116" r="14" fill="#fef08a" stroke="#0f172a" strokeWidth="3" />
          <circle cx="48" cy="116" r="10" fill="#fef9c3" stroke="#eab308" strokeWidth="1.5" />
          <line x1="48" y1="106" x2="48" y2="126" stroke="#eab308" strokeWidth="1.5" />
          <line x1="38" y1="116" x2="58" y2="116" stroke="#eab308" strokeWidth="1.5" />
        </svg>
      );

    case 'أمثال ومصطلحات محكية':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Ancient Parchment Scroll */}
          <path d="M38 28 C28 28 26 40 36 44 L36 122 C26 122 28 136 38 136 L118 136 C130 136 132 122 120 122 L120 44 C132 40 130 28 118 28 Z" fill="#fef3c7" stroke="#0f172a" strokeWidth="4" />
          {/* Scroll rolls */}
          <path d="M34 32 C30 32 30 40 36 42 L120 42 C126 40 126 32 120 32 Z" fill="#fde68a" stroke="#0f172a" strokeWidth="3" />
          <path d="M34 124 C30 124 30 132 36 134 L120 134 C126 132 126 124 120 124 Z" fill="#fde68a" stroke="#0f172a" strokeWidth="3" />

          {/* Calligraphy / Quotes lines */}
          <path d="M50 56 Q75 52 105 56" stroke="#b45309" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M54 72 Q80 68 102 72" stroke="#b45309" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M48 88 Q75 84 106 88" stroke="#b45309" strokeWidth="4" strokeLinecap="round" fill="none" />

          {/* Quotation Marks Comic Bubble */}
          <circle cx="118" cy="46" r="16" fill="#f97316" stroke="#0f172a" strokeWidth="3" />
          <text x="118" y="54" textAnchor="middle" fill="#ffffff" fontWeight="900" fontSize="22" fontFamily="serif">“</text>

          {/* Arabic Coffee Finjan (فنجان قهوة شامي) in front */}
          <path d="M96 110 L100 138 Q118 140 132 138 L136 110 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="3.5" />
          <ellipse cx="116" cy="110" rx="20" ry="6" fill="#78350f" stroke="#0f172a" strokeWidth="2.5" />
          {/* Blue arabesque pattern on cup */}
          <path d="M102 122 Q116 126 130 122" stroke="#0284c7" strokeWidth="2.5" fill="none" />
        </svg>
      );

    case 'مشاهير وشخصيات سورية':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Classical Roman / Palmyrene Column */}
          {/* Capital top */}
          <path d="M38 34 L122 34 L114 48 L46 48 Z" fill="#e2e8f0" stroke="#0f172a" strokeWidth="3.5" />
          <rect x="44" y="24" width="72" height="10" rx="3" fill="#cbd5e1" stroke="#0f172a" strokeWidth="3.5" />
          
          {/* Column Shaft with fluting */}
          <rect x="52" y="48" width="56" height="76" fill="#f8fafc" stroke="#0f172a" strokeWidth="3.5" />
          <line x1="63" y1="48" x2="63" y2="124" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="74" y1="48" x2="74" y2="124" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="86" y1="48" x2="86" y2="124" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="97" y1="48" x2="97" y2="124" stroke="#94a3b8" strokeWidth="2.5" />

          {/* Column Base */}
          <path d="M46 124 L114 124 L122 136 L38 136 Z" fill="#cbd5e1" stroke="#0f172a" strokeWidth="3.5" />
          <rect x="34" y="136" width="92" height="10" rx="3" fill="#94a3b8" stroke="#0f172a" strokeWidth="3.5" />

          {/* Golden Laurel Wreath */}
          <path d="M44 65 C32 80 32 105 48 118" stroke="#f59e0b" strokeWidth="5" strokeLinecap="round" fill="none" />
          <path d="M116 65 C128 80 128 105 112 118" stroke="#f59e0b" strokeWidth="5" strokeLinecap="round" fill="none" />

          {/* Golden Star of Syria */}
          <polygon points="80,56 84,68 96,68 86,76 90,88 80,80 70,88 74,76 64,68 76,68" fill="#fbbf24" stroke="#0f172a" strokeWidth="2.5" />
        </svg>
      );

    case 'جغرافيا ومعالم وآثار':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Mount Qasioun mountain ridge in background */}
          <polygon points="15,100 55,50 95,95 130,45 155,100" fill="#99f6e4" stroke="#0f172a" strokeWidth="3" />

          {/* Aleppo / Damascus Ancient Fortress Gate (قلعة حلب) */}
          {/* Left Tower */}
          <rect x="26" y="65" width="34" height="65" fill="#f59e0b" stroke="#0f172a" strokeWidth="3.5" />
          {/* Left Battlement crenellations */}
          <rect x="24" y="55" width="10" height="12" fill="#d97706" stroke="#0f172a" strokeWidth="2.5" />
          <rect x="38" y="55" width="10" height="12" fill="#d97706" stroke="#0f172a" strokeWidth="2.5" />
          <rect x="52" y="55" width="10" height="12" fill="#d97706" stroke="#0f172a" strokeWidth="2.5" />

          {/* Right Tower */}
          <rect x="100" y="65" width="34" height="65" fill="#f59e0b" stroke="#0f172a" strokeWidth="3.5" />
          {/* Right Battlement */}
          <rect x="98" y="55" width="10" height="12" fill="#d97706" stroke="#0f172a" strokeWidth="2.5" />
          <rect x="112" y="55" width="10" height="12" fill="#d97706" stroke="#0f172a" strokeWidth="2.5" />
          <rect x="126" y="55" width="10" height="12" fill="#d97706" stroke="#0f172a" strokeWidth="2.5" />

          {/* Center Fortress Wall & Grand Arch */}
          <rect x="56" y="75" width="48" height="55" fill="#fbbf24" stroke="#0f172a" strokeWidth="3.5" />
          {/* Grand Horseshoe Arch Gate */}
          <path d="M66 130 L66 102 C66 90 94 90 94 102 L94 130 Z" fill="#0f172a" stroke="#0f172a" strokeWidth="2" />
          
          {/* Stone bridge ramp */}
          <polygon points="54,130 106,130 120,146 40,146" fill="#cbd5e1" stroke="#0f172a" strokeWidth="3" />
        </svg>
      );

    case 'كأس سوريا ورياضة زمان':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Golden Trophy Cup */}
          <path d="M50 35 L110 35 L104 80 Q80 102 56 80 Z" fill="#fbbf24" stroke="#0f172a" strokeWidth="4" />
          {/* Trophy Handles */}
          <path d="M50 42 C30 42 28 72 52 75" stroke="#0f172a" strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M110 42 C130 42 132 72 108 75" stroke="#0f172a" strokeWidth="4" fill="none" strokeLinecap="round" />
          {/* Trophy Stem & Base */}
          <rect x="74" y="94" width="12" height="18" fill="#d97706" stroke="#0f172a" strokeWidth="3.5" />
          <path d="M55 112 L105 112 L112 128 L48 128 Z" fill="#b45309" stroke="#0f172a" strokeWidth="3.5" />

          {/* Classic Soccer Ball in front */}
          <circle cx="106" cy="116" r="22" fill="#ffffff" stroke="#0f172a" strokeWidth="3.5" />
          {/* Soccer ball pentagons */}
          <polygon points="106,104 114,110 111,119 101,119 98,110" fill="#0f172a" />
          <line x1="106" y1="104" x2="106" y2="94" stroke="#0f172a" strokeWidth="2.5" />
          <line x1="114" y1="110" x2="124" y2="107" stroke="#0f172a" strokeWidth="2.5" />
          <line x1="111" y1="119" x2="119" y2="128" stroke="#0f172a" strokeWidth="2.5" />
          <line x1="101" y1="119" x2="93" y2="128" stroke="#0f172a" strokeWidth="2.5" />
          <line x1="98" y1="110" x2="88" y2="107" stroke="#0f172a" strokeWidth="2.5" />
        </svg>
      );

    case 'قدود وموشحات حلبية':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Syrian Wooden Oud (العود الحلبي) */}
          {/* Body */}
          <ellipse cx="72" cy="98" rx="42" ry="36" fill="#b45309" stroke="#0f172a" strokeWidth="4" />
          {/* Wooden bowl strips */}
          <path d="M42 98 Q72 130 102 98" stroke="#78350f" strokeWidth="2" fill="none" />
          <path d="M52 82 Q72 134 92 82" stroke="#78350f" strokeWidth="2" fill="none" />
          {/* Rosette soundhole */}
          <circle cx="72" cy="95" r="12" fill="#451a03" stroke="#0f172a" strokeWidth="3" />
          <circle cx="72" cy="95" r="7" fill="#fde68a" stroke="#0f172a" strokeWidth="2" />
          {/* Neck */}
          <rect x="67" y="32" width="10" height="42" fill="#78350f" stroke="#0f172a" strokeWidth="3.5" />
          {/* Pegbox bent back */}
          <path d="M67 32 L60 18 L70 18 L77 32 Z" fill="#92400e" stroke="#0f172a" strokeWidth="3" />
          {/* Pegs */}
          <circle cx="58" cy="22" r="3" fill="#fbbf24" stroke="#0f172a" strokeWidth="1.5" />
          <circle cx="58" cy="28" r="3" fill="#fbbf24" stroke="#0f172a" strokeWidth="1.5" />
          {/* Strings */}
          <line x1="70" y1="32" x2="70" y2="114" stroke="#fef08a" strokeWidth="1.5" />
          <line x1="74" y1="32" x2="74" y2="114" stroke="#fef08a" strokeWidth="1.5" />

          {/* Flying Musical Notes */}
          <path d="M108 38 L128 32 L128 55 L108 61 Z" fill="#0f172a" />
          <circle cx="106" cy="62" r="7" fill="#0f172a" />
          <circle cx="126" cy="56" r="7" fill="#0f172a" />
        </svg>
      );

    case 'حارات دمشق وعمارة زمان':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Damascene Stone Horseshoe Arch (قنطرة شامية) */}
          <path d="M25 140 L25 70 C25 25 135 25 135 70 L135 140" stroke="#0f172a" strokeWidth="5" fill="#fef08a" />
          {/* Ablaq Striped Arch Stones (حجر أبلق أبيض وأسود) */}
          <path d="M35 140 L35 72 C35 38 125 38 125 72 L125 140" stroke="#0f172a" strokeWidth="3" fill="#f8fafc" />
          <path d="M48 48 L40 40 M68 34 L66 24 M92 34 L94 24 M112 48 L120 40" stroke="#0f172a" strokeWidth="4" />

          {/* Damascus Jasmine trailing (ياسمين دمشقي) */}
          <path d="M22 45 Q38 30 50 48" stroke="#15803d" strokeWidth="3" fill="none" />
          <circle cx="28" cy="40" r="5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
          <circle cx="44" cy="44" r="5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />

          {/* Damascene Courtyard Fountain (بحرة شامية) */}
          <polygon points="80,95 105,108 105,135 80,146 55,135 55,108" fill="#38bdf8" stroke="#0f172a" strokeWidth="3.5" />
          {/* Fountain Spout */}
          <ellipse cx="80" cy="115" rx="10" ry="5" fill="#0284c7" stroke="#0f172a" strokeWidth="2" />
          <line x1="80" y1="115" x2="80" y2="85" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
          <circle cx="80" cy="84" r="3" fill="#ffffff" stroke="#0284c7" strokeWidth="1.5" />
        </svg>
      );

    case 'سينما ومسرح سوري':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Cinema Film Clapperboard & Reel */}
          <circle cx="50" cy="52" r="28" fill="#64748b" stroke="#0f172a" strokeWidth="4" />
          <circle cx="50" cy="52" r="10" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
          <circle cx="36" cy="45" r="5" fill="#0f172a" />
          <circle cx="64" cy="45" r="5" fill="#0f172a" />
          <circle cx="50" cy="68" r="5" fill="#0f172a" />

          {/* Theatre Comedy & Tragedy Masks */}
          {/* Comedy Mask (Smiling) */}
          <path d="M65 72 C65 60 105 60 105 72 C105 108 90 120 85 120 C80 120 65 108 65 72 Z" fill="#fbbf24" stroke="#0f172a" strokeWidth="3.5" />
          <circle cx="76" cy="80" r="3.5" fill="#0f172a" />
          <circle cx="94" cy="80" r="3.5" fill="#0f172a" />
          <path d="M76 96 Q85 108 94 96" stroke="#0f172a" strokeWidth="3.5" fill="none" strokeLinecap="round" />

          {/* Tragedy Mask (Behind) */}
          <path d="M100 82 C100 70 135 70 135 82 C135 116 122 126 118 126 C114 126 100 116 100 82 Z" fill="#f87171" stroke="#0f172a" strokeWidth="3.5" />
          <circle cx="110" cy="90" r="3" fill="#0f172a" />
          <circle cx="125" cy="90" r="3" fill="#0f172a" />
          <path d="M110 108 Q118 100 125 108" stroke="#0f172a" strokeWidth="3" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'عادات وتقاليد وضيافة':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Traditional Syrian Brass Dallah (دلة القهوة المرة) */}
          {/* Spout */}
          <path d="M54 75 Q32 60 28 42 Q38 46 54 62" fill="#d97706" stroke="#0f172a" strokeWidth="3" />
          {/* Lid & Finial */}
          <polygon points="76,14 84,14 80,6" fill="#f59e0b" stroke="#0f172a" strokeWidth="2.5" />
          <path d="M64 42 L96 42 L80 14 Z" fill="#fbbf24" stroke="#0f172a" strokeWidth="3.5" />
          {/* Pot Neck & Body */}
          <path d="M66 42 L66 65 Q50 90 52 118 L108 118 Q110 90 94 65 L94 42 Z" fill="#f59e0b" stroke="#0f172a" strokeWidth="4" />
          {/* Base */}
          <path d="M50 118 L110 118 L116 132 L44 132 Z" fill="#d97706" stroke="#0f172a" strokeWidth="3.5" />
          {/* Big Curved Handle */}
          <path d="M94 52 C126 52 128 105 106 112" stroke="#0f172a" strokeWidth="4" fill="none" strokeLinecap="round" />

          {/* Steaming Finjan (فنجان القهوة المرة) */}
          <path d="M110 105 L114 132 Q128 134 140 132 L144 105 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
          <ellipse cx="127" cy="105" rx="17" ry="5" fill="#451a03" stroke="#0f172a" strokeWidth="2" />
          <path d="M124 96 Q122 86 128 78" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        </svg>
      );

    case 'بادية وسهل وجبل':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Snowy Mountain Peak (Mount Hermon / جبل الشيخ) */}
          <polygon points="20,118 80,38 140,118" fill="#6366f1" stroke="#0f172a" strokeWidth="4" />
          {/* Snowcap */}
          <polygon points="62,60 80,38 98,60 90,66 80,58 70,66" fill="#ffffff" stroke="#0f172a" strokeWidth="2.5" />

          {/* Golden Wheat Sheaves of Hauran (سنابل حوران) */}
          <path d="M60 135 Q50 95 38 75" stroke="#d97706" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <ellipse cx="38" cy="74" rx="6" ry="10" fill="#fbbf24" stroke="#0f172a" strokeWidth="2" transform="rotate(-25 38 74)" />
          <ellipse cx="44" cy="88" rx="6" ry="10" fill="#fbbf24" stroke="#0f172a" strokeWidth="2" transform="rotate(-25 44 88)" />

          <path d="M100 135 Q110 95 122 75" stroke="#d97706" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <ellipse cx="122" cy="74" rx="6" ry="10" fill="#fbbf24" stroke="#0f172a" strokeWidth="2" transform="rotate(25 122 74)" />
          <ellipse cx="116" cy="88" rx="6" ry="10" fill="#fbbf24" stroke="#0f172a" strokeWidth="2" transform="rotate(25 116 88)" />

          {/* Desert Sun / Palm silhouette */}
          <circle cx="122" cy="40" r="14" fill="#fbbf24" stroke="#0f172a" strokeWidth="2.5" />
        </svg>
      );

    case 'الثورة السورية':
      return (
        <svg viewBox="0 0 160 160" width="100%" height="100%" style={{ filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.15))' }}>
          {/* Flag Shield / Banner */}
          <rect x="25" y="42" width="110" height="24" rx="4" fill="#007a3d" stroke="#0f172a" strokeWidth="3" />
          <rect x="25" y="66" width="110" height="24" fill="#ffffff" stroke="#0f172a" strokeWidth="3" />
          <rect x="25" y="90" width="110" height="24" rx="4" fill="#1e293b" stroke="#0f172a" strokeWidth="3" />

          {/* Three Red Stars */}
          <polygon points="50,72 53,78 60,78 54,82 56,88 50,84 44,88 46,82 40,78 47,78" fill="#dc2626" stroke="#0f172a" strokeWidth="1.2" />
          <polygon points="80,72 83,78 90,78 84,82 86,88 80,84 74,88 76,82 70,78 77,78" fill="#dc2626" stroke="#0f172a" strokeWidth="1.2" />
          <polygon points="110,72 113,78 120,78 114,82 116,88 110,84 104,88 106,82 100,78 107,78" fill="#dc2626" stroke="#0f172a" strokeWidth="1.2" />

          {/* Olive Branch & Peace symbol */}
          <path d="M45 130 Q80 115 115 130" stroke="#007a3d" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <ellipse cx="65" cy="120" rx="4" ry="7" fill="#10b981" stroke="#0f172a" strokeWidth="1.5" transform="rotate(-30 65 120)" />
          <ellipse cx="95" cy="120" rx="4" ry="7" fill="#10b981" stroke="#0f172a" strokeWidth="1.5" transform="rotate(30 95 120)" />
        </svg>
      );

    default:
      return (
        <div style={{ fontSize: '3rem', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#007a3d' }}>
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </div>
      );
  }
}

export default CategoryIllustration;
