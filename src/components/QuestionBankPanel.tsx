import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Copy, Loader2, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { QuestionBankItem, QuestionCategory, QuestionDifficulty } from '../../shared/types.ts';

const DIFF_BADGE: Record<QuestionDifficulty, string> = {
  easy: 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2] dark:bg-[#103828] dark:text-[#7DE0B0] dark:border-[#1E6145]',
  medium: 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A] dark:bg-[#3A2E0D] dark:text-[#F6D365] dark:border-[#695219]',
  hard: 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3] dark:bg-[#3C1717] dark:text-[#F69B95] dark:border-[#6B2624]',
};

export const QuestionBankPanel: React.FC = () => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();
  const [items, setItems] = useState<QuestionBankItem[]>([]);
  const [roleTags, setRoleTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState<QuestionCategory | 'all'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<QuestionDifficulty | 'all'>('all');

  const [showAdd, setShowAdd] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [expectedSignals, setExpectedSignals] = useState('');
  const [tagsInput, setTagsInput] = useState('Backend, Staff');
  const [category, setCategory] = useState<QuestionCategory>('system_design');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('medium');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      if (roleFilter !== 'all') qs.set('roleTag', roleFilter);
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (difficultyFilter !== 'all') qs.set('difficulty', difficultyFilter);
      const res = await apiFetch<{ items: QuestionBankItem[]; roleTags: string[] }>(
        `/api/hr/question-bank?${qs.toString()}`
      );
      setItems(res.items || []);
      setRoleTags(res.roleTags || []);
    } catch (err) {
      notify('Could not load question bank', 'error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, categoryFilter, difficultyFilter, notify, query, roleFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const roleTagsParsed = tagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (roleTagsParsed.length === 0) {
      notify('Add at least one role tag', 'warning');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/hr/question-bank', {
        method: 'POST',
        body: JSON.stringify({
          prompt: prompt.trim(),
          category,
          difficulty,
          roleTags: roleTagsParsed,
          expectedSignals: expectedSignals.trim(),
        }),
      });
      setPrompt('');
      setExpectedSignals('');
      setShowAdd(false);
      notify('Question added to bank', 'success');
      await load();
    } catch (err) {
      notify('Could not add question', 'error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/hr/question-bank/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notify('Question removed', 'success');
      await load();
    } catch (err) {
      notify('Delete failed', 'error', (err as Error).message);
    }
  };

  const handleCopy = async (item: QuestionBankItem) => {
    try {
      await navigator.clipboard.writeText(`${item.prompt}\n\nSignals to listen for: ${item.expectedSignals}`);
      notify('Question & rubric copied', 'success');
    } catch {
      notify('Copy failed', 'warning');
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#0D6472] dark:text-[#66C7DC]" />
          <h3 className="text-sm font-bold text-[#063B47] dark:text-[#E6F0F4]">Interview Question Bank</h3>
          <span className="text-[11px] font-mono text-[#526872]">({items.length})</span>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" /> {showAdd ? 'Close Form' : 'Add Question'}
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-[#CFE3EA] dark:border-[#244454] bg-[#F8FBFD] dark:bg-[#122630] p-4 space-y-3 text-xs"
        >
          <label className="block space-y-1">
            <span className="font-semibold text-[#063B47] dark:text-[#E6F0F4]">Interview Prompt *</span>
            <textarea
              required
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Write a clear, structured interview question..."
              className="w-full rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] px-3 py-2 text-[#063B47] dark:text-[#E6F0F4]"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-[#063B47] dark:text-[#E6F0F4]">Expected Answer Signals *</span>
            <textarea
              required
              rows={2}
              value={expectedSignals}
              onChange={(e) => setExpectedSignals(e.target.value)}
              placeholder="What strong candidates should mention or demonstrate..."
              className="w-full rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] px-3 py-2 text-[#063B47] dark:text-[#E6F0F4]"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="font-semibold text-[#526872]">Role Tags (comma-separated)</span>
              <input
                required
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                className="w-full rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#526872]">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as QuestionCategory)}
                className="w-full rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] px-2.5 py-1.5"
              >
                <option value="technical">Technical</option>
                <option value="system_design">System Design</option>
                <option value="problem_solving">Problem Solving</option>
                <option value="behavioral">Behavioral</option>
                <option value="role_fit">Role Fit</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#526872]">Difficulty</span>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                className="w-full rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-white dark:bg-[#0E1F27] px-2.5 py-1.5"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white font-semibold disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Question
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-5 relative">
          <Search className="w-3.5 h-3.5 text-[#526872] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prompts, signals, tags..."
            className="w-full rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="sm:col-span-3 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Role Tags</option>
          {roleTags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as QuestionCategory | 'all')}
          className="sm:col-span-2 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Types</option>
          <option value="technical">Technical</option>
          <option value="system_design">System Design</option>
          <option value="problem_solving">Problem Solving</option>
          <option value="behavioral">Behavioral</option>
          <option value="role_fit">Role Fit</option>
        </select>
        <select
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value as QuestionDifficulty | 'all')}
          className="sm:col-span-2 rounded-lg border border-[#DCE7EE] dark:border-[#244454] bg-[#F3F8FB] dark:bg-[#122630] px-2.5 py-1.5 text-xs"
        >
          <option value="all">Any Difficulty</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#526872]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0D6472]" /> Loading questions...
        </div>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#526872]">No questions match your current filters.</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[#DCE7EE] dark:border-[#244454] bg-white/90 dark:bg-[#0E1F27] p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-[#063B47] dark:text-[#E6F0F4] leading-snug">
                  {item.prompt}
                </p>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(item)}
                    title="Copy prompt & expected signals"
                    className="p-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] hover:bg-[#E7F3F8] dark:hover:bg-[#1B3A48] text-[#0D6472] dark:text-[#66C7DC]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    title="Delete question"
                    className="p-1.5 rounded-lg border border-[#DCE7EE] dark:border-[#244454] hover:bg-[#FDECEA] dark:hover:bg-[#3C1717] text-[#B42318] dark:text-[#F69B95]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-[#526872]">
                <strong className="text-[#063B47] dark:text-[#C5DBE4]">Signals:</strong> {item.expectedSignals}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${DIFF_BADGE[item.difficulty]}`}>
                  {item.difficulty}
                </span>
                <span className="px-2 py-0.5 rounded border text-[10px] font-bold uppercase bg-[#F3F8FB] dark:bg-[#122630] border-[#DCE7EE] dark:border-[#244454] text-[#0D6472] dark:text-[#7FD1E3]">
                  {item.category.replace('_', ' ')}
                </span>
                {item.roleTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setRoleFilter(tag)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E7F3F8] dark:bg-[#133240] text-[#063B47] dark:text-[#C5DBE4] text-[10px] font-semibold hover:opacity-80"
                  >
                    <Tag className="w-2.5 h-2.5" /> {tag}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
