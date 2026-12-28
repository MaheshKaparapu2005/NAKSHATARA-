import React from 'react';

interface LogoProps {
  size?: number;
  showWordmark?: boolean;
  variant?: 'light' | 'dark';
  styleVariant?: 'outline' | 'filled';
  showSubline?: boolean;
  className?: string;
}

/**
 * Crisp NISI four-ring emblem faithfully matching the Nakshatra IT Solutions India Pvt. Ltd. identity.
 */
export const NakshataraLogo: React.FC<LogoProps> = ({
  size = 32,
  showWordmark = false,
  variant = 'light',
  styleVariant = 'outline',
  showSubline = false,
  className = '',
}) => {
  const letters =
    styleVariant === 'filled'
      ? [
          { ch: 'N', color: '#E02D30', cx: 20 },
          { ch: 'I', color: '#0095D9', cx: 56 },
          { ch: 'S', color: '#39B54A', cx: 92 },
          { ch: 'I', color: '#F5C018', cx: 128 },
        ]
      : [
          { ch: 'N', color: '#E94B3C', cx: 20 },
          { ch: 'I', color: '#2896E6', cx: 56 },
          { ch: 'S', color: '#2BB673', cx: 92 },
          { ch: 'I', color: '#F0C43C', cx: 128 },
        ];
  const height = size;
  const width = Math.round(size * 3.7);
  const textColor = variant === 'dark' ? '#FFFFFF' : '#063B47';
  const subColor = variant === 'dark' ? 'rgba(255,255,255,0.88)' : '#3C545E';

  return (
    <span className={`inline-flex flex-col items-start shrink-0 ${className}`}>
      <span className="inline-flex items-center gap-2.5 shrink-0">
        <svg
          width={width}
          height={height}
          viewBox="0 0 148 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="NISI — Nakshatra IT Solutions India Pvt. Ltd."
          className="shrink-0"
        >
          {letters.map((l) => (
            <g key={`${l.ch}-${l.cx}`}>
              <circle
                cx={l.cx}
                cy="20"
                r="15.5"
                fill={
                  styleVariant === 'filled'
                    ? l.color
                    : variant === 'dark'
                      ? 'rgba(255,255,255,0.08)'
                      : '#FFFFFF'
                }
                stroke={styleVariant === 'filled' ? '#FFFFFF' : l.color}
                strokeWidth={styleVariant === 'filled' ? '1.6' : '3.6'}
              />
              {styleVariant === 'filled' ? (
                <circle
                  cx={l.cx}
                  cy="20"
                  r="13.2"
                  fill="none"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="0.9"
                />
              ) : (
                <circle
                  cx={l.cx}
                  cy="20"
                  r="12"
                  fill="none"
                  stroke={l.color}
                  strokeOpacity="0.18"
                  strokeWidth="1"
                />
              )}
              <text
                x={l.cx}
                y="26"
                textAnchor="middle"
                fill={styleVariant === 'filled' ? '#FFFFFF' : l.color}
                fontSize="16.5"
                fontWeight="800"
                fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
              >
                {l.ch}
              </text>
            </g>
          ))}
        </svg>
        {showWordmark && (
          <span
            className="font-display text-base font-extrabold tracking-tight whitespace-nowrap shrink-0"
            style={{ color: textColor }}
          >
            NISI
          </span>
        )}
      </span>
      {showSubline && (
        <span
          className="text-[9.5px] font-bold tracking-[0.07em] mt-1 whitespace-nowrap"
          style={{ color: subColor }}
        >
          NAKSHATRA IT SOLUTIONS INDIA PVT. LTD.
        </span>
      )}
    </span>
  );
};
