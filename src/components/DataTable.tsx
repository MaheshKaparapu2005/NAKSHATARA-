import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Bookmark, ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

interface SavedTableView {
  id: string;
  name: string;
  query: string;
  sortKey: string | null;
  sortDir: 'asc' | 'desc';
}

interface DataTableProps<T extends { id: string }> {
  rows: T[];
  columns: ColumnDef<T>[];
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  toolbarExtra?: React.ReactNode;
  storageKey?: string;
}

function readSavedViews(key: string): SavedTableView[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  searchPlaceholder = 'Search records...',
  searchFilter,
  pageSize = 6,
  emptyTitle = 'No matching records',
  emptyDescription = 'Try adjusting your search or filter criteria.',
  emptyAction,
  toolbarExtra,
  storageKey,
}: DataTableProps<T>) {
  const effectiveKey = storageKey || `nakshatara_table_views_${columns.map((c) => c.key).join('_').slice(0, 48)}`;
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [savedViews, setSavedViews] = useState<SavedTableView[]>(() => readSavedViews(effectiveKey));
  const [savingName, setSavingName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  const persistViews = (next: SavedTableView[]) => {
    setSavedViews(next);
    try {
      window.localStorage.setItem(effectiveKey, JSON.stringify(next));
    } catch {
      // ignore quota/private mode errors
    }
  };

  const handleSaveView = (e: React.FormEvent) => {
    e.preventDefault();
    const label = savingName.trim();
    if (!label) return;
    const next: SavedTableView[] = [
      { id: `vw_${Date.now()}`, name: label.slice(0, 32), query, sortKey, sortDir },
      ...savedViews.filter((v) => v.name.toLowerCase() !== label.toLowerCase()),
    ].slice(0, 6);
    persistViews(next);
    setSavingName('');
    setShowSaveInput(false);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchFilter) return rows;
    return rows.filter((r) => searchFilter(r, q));
  }, [rows, query, searchFilter]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return filtered;
    return [...filtered].sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [filtered, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  return (
    <div className="glass-panel rounded-2xl overflow-hidden">
      {(searchFilter || toolbarExtra) && (
        <div className="flex flex-col gap-3 px-4 sm:px-5 py-4 border-b border-[#DCE7EE] bg-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {searchFilter ? (
              <div className="relative max-w-xs w-full">
                <Search className="w-4 h-4 text-[#526872] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full bg-[#F3F8FB] border border-[#DCE7EE] rounded-lg pl-9 pr-3 py-2 text-sm text-[#0C232B] placeholder:text-[#526872]/70 focus:border-[#0D6472] focus:bg-white"
                />
              </div>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {searchFilter && !showSaveInput && (
                <button
                  type="button"
                  onClick={() => setShowSaveInput(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] hover:bg-[#E7F3F8] text-[#063B47] text-xs font-semibold"
                >
                  <Bookmark className="w-3.5 h-3.5 text-[#0D6472]" /> Save View
                </button>
              )}
              {showSaveInput && (
                <form onSubmit={handleSaveView} className="inline-flex items-center gap-1.5">
                  <input
                    autoFocus
                    type="text"
                    value={savingName}
                    onChange={(e) => setSavingName(e.target.value)}
                    placeholder="View name..."
                    className="w-32 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-2.5 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D6472] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3 h-3" /> Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSaveInput(false)}
                    className="p-1 text-[#526872]"
                    aria-label="Cancel save view"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
              {toolbarExtra}
            </div>
          </div>

          {savedViews.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#526872] mr-1">
                Saved Views:
              </span>
              {savedViews.map((vw) => (
                <span
                  key={vw.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#CFE3EA] bg-[#E7F3F8] text-[11px] font-semibold text-[#063B47]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setQuery(vw.query);
                      setSortKey(vw.sortKey);
                      setSortDir(vw.sortDir);
                      setPage(1);
                    }}
                    className="hover:underline"
                  >
                    {vw.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete view ${vw.name}`}
                    onClick={() => persistViews(savedViews.filter((x) => x.id !== vw.id))}
                    className="text-[#526872] hover:text-[#B42318]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#DCE7EE] text-xs font-semibold text-[#063B47] bg-[#F3F8FB]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`px-5 py-3.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  {col.sortable && col.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={`inline-flex items-center gap-1.5 hover:text-[#0D6472] transition-colors ${
                        col.align === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      <span>{col.header}</span>
                      <ArrowUpDown className={`w-3.5 h-3.5 ${sortKey === col.key ? 'text-[#0D6472]' : 'opacity-45'}`} />
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E7F0F5] text-sm bg-white">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-5 py-12 text-center">
                  <p className="text-sm font-semibold text-[#063B47]">{emptyTitle}</p>
                  <p className="text-xs text-[#526872] mt-1">{emptyDescription}</p>
                  {emptyAction && <div className="mt-4">{emptyAction}</div>}
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr key={row.id} className="hover:bg-[#F3F8FB] transition-colors">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-5 py-3.5 align-middle text-[#0C232B] ${col.align === 'right' ? 'text-right tabular-nums' : 'text-left'}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {sorted.length > pageSize && (
        <div className="flex items-center justify-between px-5 py-3 border-t border-[#DCE7EE] text-xs text-[#526872] bg-[#F8FBFD]">
          <span className="tabular-nums">
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, sorted.length)} of {sorted.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="p-1.5 rounded-lg border border-[#DCE7EE] bg-white hover:bg-[#E7F3F8] disabled:opacity-35 transition-colors text-[#063B47]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 tabular-nums font-mono text-[#063B47] font-semibold">
              {currentPage}/{totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="p-1.5 rounded-lg border border-[#DCE7EE] bg-white hover:bg-[#E7F3F8] disabled:opacity-35 transition-colors text-[#063B47]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
