import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CornerDownLeft, Search } from 'lucide-react';

export interface PaletteItem {
  id: string;
  label: string;
  group: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: PaletteItem[];
  placeholder?: string;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  items,
  placeholder = 'Jump to a workspace or run an action...',
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false)
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  const groups = Array.from(new Set(filtered.map((i) => i.group)));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
    >
      <button
        type="button"
        aria-label="Close command palette"
        onClick={onClose}
        className="absolute inset-0 bg-[#072D3C]/50 backdrop-blur-[2px] cursor-default"
      />
      <div className="relative z-10 w-full max-w-xl rounded-2xl bg-white border border-[#DCE7EE] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E7F0F5]">
          <Search className="w-4.5 h-4.5 text-[#0095D9] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            className="flex-1 bg-transparent text-sm text-[#072D3C] placeholder:text-[#788D97] outline-none"
          />
          <kbd className="text-[10px] font-mono font-semibold text-[#526872] bg-[#F4F8FA] border border-[#DCE7EE] px-1.5 py-0.5 rounded">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <p className="text-xs text-[#526872] text-center py-8">
              No matching pages or actions for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group} className="mb-1.5 last:mb-0">
                <p className="px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6B808A]">
                  {group}
                </p>
                {filtered
                  .filter((i) => i.group === group)
                  .map((item) => {
                    const idx = filtered.indexOf(item);
                    const Icon = item.icon;
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          item.onSelect();
                          onClose();
                        }}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          active ? 'bg-[#E7F3F8] text-[#072D3C]' : 'text-[#314852] hover:bg-[#F8FBFD]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              active ? 'bg-[#072D3C] text-white' : 'bg-[#F4F8FA] text-[#072D3C]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{item.label}</p>
                            {item.subtitle && (
                              <p className="text-[11px] text-[#526872] truncate">{item.subtitle}</p>
                            )}
                          </div>
                        </div>
                        {active ? (
                          <CornerDownLeft className="w-4 h-4 text-[#0095D9] shrink-0" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 text-[#9BB0BB] shrink-0" />
                        )}
                      </button>
                    );
                  })}
              </div>
            ))
          )}
        </div>

        <footer className="px-4 py-2 border-t border-[#E7F0F5] bg-[#F8FBFD] flex items-center justify-between text-[11px] text-[#6B808A]">
          <span>Use ↑ ↓ arrows to navigate · Enter to open</span>
          <span className="font-mono">NISI Command</span>
        </footer>
      </div>
    </div>
  );
};
