import React from 'react';
import {
  ArrowUp,
  ShieldCheck,
  FileText,
  Scale,
  Info,
  Play,
  Heart,
  Mail,
  Sparkles,
  Award,
  ChevronLeft
} from 'lucide-react';
import logoMain from '../assets/logo-transparent.webp';

/**
 * SyrianGreenFlag
 * علم سوريا الأخضر ذو النجوم الثلاث (أخضر، أبيض، أسود مع 3 نجمات حمراء)
 */
export function SyrianGreenFlag({ width = 36, height = 24, className = '' }) {
  return (
    <svg
      viewBox="0 0 60 40"
      width={width}
      height={height}
      className={`syrian-green-flag-svg ${className}`}
      xmlns="http://www.w3.org/2000/svg"
      style={{ borderRadius: '3px', overflow: 'hidden', display: 'inline-block', verticalAlign: 'middle', boxShadow: '0 2px 8px rgba(0,0,0,0.35)' }}
      aria-label="علم سوريا الأخضر ذو النجوم الثلاث"
    >
      <defs>
        <path
          id="flag-red-star"
          fill="#ce1126"
          d="M 0,-4.5 L 1.35,-1.35 L 4.5,-1.35 L 1.9,0.6 L 2.85,3.8 L 0,1.85 L -2.85,3.8 L -1.9,0.6 L -4.5,-1.35 L -1.35,-1.35 Z"
        />
      </defs>
      {/* Top Stripe: Green */}
      <rect x="0" y="0" width="60" height="13.33" fill="#007a3d" />
      {/* Middle Stripe: White */}
      <rect x="0" y="13.33" width="60" height="13.34" fill="#ffffff" />
      {/* Bottom Stripe: Black */}
      <rect x="0" y="26.67" width="60" height="13.33" fill="#111827" />
      {/* Three Red Stars */}
      <use href="#flag-red-star" x="15" y="20" />
      <use href="#flag-red-star" x="30" y="20" />
      <use href="#flag-red-star" x="45" y="20" />
    </svg>
  );
}

export function Footer({
  onStart,
  onOpenRules,
  onOpenLegalTab
}) {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToCards = () => {
    const el = document.getElementById('tactical-cards-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const scrollToCategories = () => {
    window.scrollTo({ top: 480, behavior: 'smooth' });
  };

  return (
    <footer className="seenjeem-footer-root" role="contentinfo" aria-label="تذييل الموقع ومعلومات الحقوق">
      {/* Decorative Syrian Top Ribbon (Green, White with 3 Red Stars, Black) */}
      <div className="footer-top-ribbon" aria-hidden="true">
        <div className="footer-ribbon-stripe green" />
        <div className="footer-ribbon-stripe white">
          <svg viewBox="0 0 50 12" width="46" height="10" className="ribbon-stars-svg" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <path
                id="ribbon-red-star"
                fill="#ce1126"
                d="M 0,-4.5 L 1.35,-1.35 L 4.5,-1.35 L 1.9,0.6 L 2.85,3.8 L 0,1.85 L -2.85,3.8 L -1.9,0.6 L -4.5,-1.35 L -1.35,-1.35 Z"
              />
            </defs>
            <use href="#ribbon-red-star" x="5" y="6" />
            <use href="#ribbon-red-star" x="30" y="6" />
            <use href="#ribbon-red-star" x="50" y="6" />
          </svg>
        </div>
        <div className="footer-ribbon-stripe black" />
      </div>

      <div className="footer-main-container">
        {/* Upper Grid Columns */}
        <div className="footer-grid-layout">
          {/* Column 1: Brand & Identity */}
          <div className="footer-brand-column">
            <div className="footer-logo-title-row" onClick={scrollToTop} style={{ cursor: 'pointer' }}>
              <img src={logoMain} alt="شعار مين قدا" className="footer-logo-img" />
              <div>
                <h3 className="footer-brand-title">مين قدا</h3>
                <span className="footer-brand-tagline">لعبة التحدي السورية الأولى</span>
              </div>
            </div>

            <p className="footer-brand-bio">
              المنصة التنافسية السورية الأقوى للمسابقات الثقافية وجلسات التحدي العائلي والشبابي. صُممت بحب وإتقان لتعكس أصالة وتاريخ الشام، حمص، وكافة المحافظات السورية.
            </p>

            <div className="footer-badge-syria">
              <SyrianGreenFlag width={22} height={15} />
              <span>صُنع بشغف للهوية والتراث السوري الأصيل</span>
            </div>
          </div>

          {/* Column 2: Quick Links */}
          <div className="footer-nav-column">
            <h4 className="footer-col-heading">
              <Play size={16} />
              <span>روابط سريعة</span>
            </h4>
            <ul className="footer-links-list">
              <li>
                <button type="button" onClick={onStart} className="footer-text-btn">
                  <ChevronLeft size={14} className="link-arrow" />
                  <span>بدء مباراة وتحدي جديد</span>
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenRules} className="footer-text-btn">
                  <ChevronLeft size={14} className="link-arrow" />
                  <span>طريقة اللعب وقواعد المسابقة</span>
                </button>
              </li>
              <li>
                <button type="button" onClick={scrollToCards} className="footer-text-btn">
                  <ChevronLeft size={14} className="link-arrow" />
                  <span>دليل وسائل المساعدة الـ 8</span>
                </button>
              </li>
              <li>
                <button type="button" onClick={scrollToCategories} className="footer-text-btn">
                  <ChevronLeft size={14} className="link-arrow" />
                  <span>تصفح الفئات الثقافية الـ 6</span>
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Legal & Policies */}
          <div className="footer-nav-column">
            <h4 className="footer-col-heading">
              <Scale size={16} />
              <span>السياسات والبنود</span>
            </h4>
            <ul className="footer-links-list">
              <li>
                <button type="button" onClick={() => onOpenLegalTab('terms')} className="footer-text-btn">
                  <FileText size={14} className="link-icon" />
                  <span>شروط الاستخدام</span>
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onOpenLegalTab('privacy')} className="footer-text-btn">
                  <ShieldCheck size={14} className="link-icon" />
                  <span>سياسة الخصوصية وحماية البيانات</span>
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onOpenLegalTab('disclaimer')} className="footer-text-btn">
                  <Scale size={14} className="link-icon" />
                  <span>إخلاء المسؤولية الترفيهي</span>
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onOpenLegalTab('about')} className="footer-text-btn">
                  <Info size={14} className="link-icon" />
                  <span>عن فكرة ورسالة المنصة</span>
                </button>
              </li>
            </ul>
          </div>

          {/* Column 4: Support & Version */}
          <div className="footer-nav-column">
            <h4 className="footer-col-heading">
              <Award size={16} />
              <span>الدعم والمجتمع</span>
            </h4>
            <div className="footer-support-box">
              <p className="footer-support-text">
                لديك اقتراح لسؤال جديد أو استفسار؟ يسعدنا دائماً تواصلكم معنا.
              </p>
              <a
                href="mailto:menqada@gmail.com"
                className="footer-contact-item"
                title="إرسال بريد إلكتروني للدعم"
                style={{ textDecoration: 'none' }}
              >
                <Mail size={16} className="contact-icon" />
                <span dir="ltr">menqada@gmail.com</span>
              </a>
              <div className="footer-version-tag">
                <Sparkles size={13} />
                <span>الإصدار V2.0 • مين قدا</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar: Copyright & Scroll to Top */}
        <div className="footer-bottom-bar">
          <div className="footer-copyright-text">
            <span>جميع الحقوق محفوظة © 2026</span>
            <strong className="footer-copyright-bold"> مين قدا </strong>
            <span className="footer-sep">•</span>
            <span>All Rights Reserved</span>
          </div>

          <div className="footer-made-with-love">
            <span>صُنع بـ</span>
            <Heart size={14} className="heart-pulse-icon" />
            <span>من أجل لمتنا وتحدياتنا السورية</span>
          </div>

          <button
            type="button"
            onClick={scrollToTop}
            className="footer-scroll-top-btn"
            title="الصعود إلى أعلى الصفحة"
            aria-label="الرجوع إلى أعلى الصفحة"
          >
            <span>للأعلى</span>
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
