import React from 'react';

export const HeroIllustration: React.FC = () => {
  return (
    <div
      className="relative w-full h-full min-h-[340px] rounded-2xl p-6 overflow-hidden flex items-center justify-center border border-[#CFE2EC]"
      style={{
        background: 'linear-gradient(135deg, #FFFFFF 0%, #E7F3F8 58%, #D6ECF5 100%)',
        boxShadow: '0 14px 34px -20px rgba(6, 59, 71, 0.24)',
      }}
    >
      {/* Subtle gold & teal swoosh accent */}
      <svg
        viewBox="0 0 560 400"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Illustration of NISI AI recruitment screening candidate profiles with a magnifying lens and structured evaluation cards"
        className="relative w-full max-w-[540px] h-auto"
      >
        {/* Background decorative swoosh */}
        <path
          d="M-20 340 C 120 270, 310 390, 580 280 L 580 420 L -20 420 Z"
          fill="#063B47"
          fillOpacity="0.06"
        />
        <path
          d="M40 366 Q 280 296 520 330"
          stroke="#F0C43C"
          strokeWidth="6"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />

        {/* Floating Candidate Profile Cards */}
        <g transform="translate(40, 52)">
          <rect width="152" height="92" rx="12" fill="#FFFFFF" stroke="#DCE7EE" strokeWidth="1.5" />
          <circle cx="30" cy="30" r="14" fill="#2896E6" fillOpacity="0.16" />
          <circle cx="30" cy="27" r="5" fill="#063B47" />
          <path d="M21 40 C21 35, 39 35, 39 40" stroke="#063B47" strokeWidth="2" strokeLinecap="round" />
          <rect x="54" y="21" width="76" height="8" rx="4" fill="#063B47" fillOpacity="0.82" />
          <rect x="54" y="34" width="52" height="6" rx="3" fill="#526872" fillOpacity="0.45" />
          <rect x="16" y="58" width="120" height="7" rx="3.5" fill="#E7F3F8" />
          <rect x="16" y="58" width="94" height="7" rx="3.5" fill="#2BB673" />
          <text x="16" y="80" fill="#2BB673" fontSize="10" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">Skills Matched</text>
        </g>

        <g transform="translate(362, 46)">
          <rect width="156" height="88" rx="12" fill="#FFFFFF" stroke="#DCE7EE" strokeWidth="1.5" />
          <circle cx="30" cy="29" r="14" fill="#2BB673" fillOpacity="0.16" />
          <circle cx="30" cy="26" r="5" fill="#063B47" />
          <path d="M21 39 C21 34, 39 34, 39 39" stroke="#063B47" strokeWidth="2" strokeLinecap="round" />
          <rect x="54" y="20" width="80" height="8" rx="4" fill="#063B47" fillOpacity="0.8" />
          <rect x="54" y="33" width="58" height="6" rx="3" fill="#526872" fillOpacity="0.4" />
          <rect x="16" y="56" width="124" height="7" rx="3.5" fill="#E7F3F8" />
          <rect x="16" y="56" width="108" height="7" rx="3.5" fill="#2896E6" />
          <text x="16" y="77" fill="#0D6472" fontSize="10" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">Rule Evidence Verified</text>
        </g>

        <g transform="translate(52, 224)">
          <rect width="144" height="80" rx="12" fill="#FFFFFF" stroke="#DCE7EE" strokeWidth="1.5" />
          <text x="16" y="26" fill="#063B47" fontSize="11" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">Interview Ready</text>
          <rect x="16" y="38" width="96" height="6" rx="3" fill="#DCE7EE" />
          <rect x="16" y="52" width="112" height="6" rx="3" fill="#F0C43C" />
        </g>

        <g transform="translate(366, 226)">
          <rect width="150" height="80" rx="12" fill="#FFFFFF" stroke="#DCE7EE" strokeWidth="1.5" />
          <text x="16" y="26" fill="#063B47" fontSize="11" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">Zero Bias Scoring</text>
          <text x="16" y="46" fill="#526872" fontSize="9.5" fontFamily="DM Sans, sans-serif">Protected attributes</text>
          <text x="16" y="61" fill="#2BB673" fontSize="10" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">Strictly Excluded</text>
        </g>

        {/* Central Connection Lines */}
        <path d="M192 98 L244 150" stroke="#0D6472" strokeWidth="1.6" strokeDasharray="4 4" />
        <path d="M362 96 L316 150" stroke="#0D6472" strokeWidth="1.6" strokeDasharray="4 4" />
        <path d="M196 254 L236 226" stroke="#0D6472" strokeWidth="1.6" strokeDasharray="4 4" />
        <path d="M366 254 L324 226" stroke="#0D6472" strokeWidth="1.6" strokeDasharray="4 4" />

        {/* Central Magnifying Lens + Top Candidate Silhouette */}
        <circle cx="280" cy="186" r="68" fill="#063B47" />
        <circle cx="280" cy="186" r="59" fill="#E7F3F8" />
        {/* Candidate silhouette */}
        <circle cx="280" cy="167" r="19" fill="#0D6472" />
        <path d="M244 228 C244 198, 316 198, 316 228" fill="#063B47" />
        {/* Magnifying handle */}
        <line x1="330" y1="236" x2="366" y2="272" stroke="#063B47" strokeWidth="12" strokeLinecap="round" />
        <line x1="330" y1="236" x2="366" y2="272" stroke="#F0C43C" strokeWidth="4" strokeLinecap="round" />
        {/* Emerald check mark ring */}
        <circle cx="326" cy="136" r="16" fill="#2BB673" stroke="#FFFFFF" strokeWidth="3" />
        <path d="M319 136 L324 141 L334 130" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
};
