import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '../context/ThemeContext';

interface ThemeToggleProps {
  variant?: 'compact' | 'labeled' | 'onDark' | 'segmented';
  className?: string;
}

const MODE_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'system', label: 'Auto', icon: Monitor },
];

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ variant = 'compact', className = '' }) => {
  const { themeMode, resolvedTheme, setThemeMode, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  if (variant === 'segmented') {
    return (
      <div
        role="group"
        aria-label="Theme preference"
        className={`grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/10 border border-white/15 ${className}`}
      >
        {MODE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = themeMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setThemeMode(opt.mode)}
              aria-pressed={active}
              className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                active
                  ? 'bg-[#2BB673] text-white shadow-xs'
                  : 'text-[#CFE3EA] hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'onDark') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${className}`}
      >
        {isDark ? <Sun className="w-3.5 h-3.5 text-[#F0C43C]" /> : <Moon className="w-3.5 h-3.5 text-[#BCEAD2]" />}
        <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
      </button>
    );
  }

  if (variant === 'labeled') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        className={`group inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#132832] hover:bg-[#E7F3F8] dark:hover:bg-[#1B3A48] text-[#063B47] dark:text-[#ECF6FA] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${className}`}
      >
        <span
          aria-hidden="true"
          className="relative inline-flex items-center w-7 h-4 rounded-md bg-[#DCE7EE] dark:bg-[#0D6472] p-0.5 transition-colors"
        >
          <span
            className={`inline-flex items-center justify-center w-3 h-3 rounded-sm bg-white shadow-xs transition-transform duration-150 ${
              isDark ? 'translate-x-3' : 'translate-x-0'
            }`}
          >
            {isDark ? (
              <Moon className="w-2 h-2 text-[#063B47]" />
            ) : (
              <Sun className="w-2 h-2 text-[#D99B06]" />
            )}
          </span>
        </span>
        <span className="hidden sm:inline">{isDark ? 'Dark' : 'Light'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={`relative p-2 rounded-lg bg-[#F3F8FB] dark:bg-[#132832] hover:bg-[#E7F3F8] dark:hover:bg-[#1B3A48] border border-[#DCE7EE] dark:border-[#244454] text-[#063B47] dark:text-[#ECF6FA] transition-colors shrink-0 ${className}`}
    >
      {isDark ? <Sun className="w-4 h-4 text-[#F0C43C]" /> : <Moon className="w-4 h-4 text-[#0D6472]" />}
    </button>
  );
};
