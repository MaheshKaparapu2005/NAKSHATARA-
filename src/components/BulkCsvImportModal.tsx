import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitMerge,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './ToastProvider';
import type { BulkImportResult } from '../../shared/types.ts';

interface BulkCsvImportModalProps {
  open: boolean;
  onClose: () => void;
  onCommitted: () => void;
}

const SAMPLE_CSV = `name,email,phone,location,headline,source,experience,education,skills
Rohan Kulkarni,rohan.kulkarni@example.com,+91 98450 11223,Bengaluru,Senior Backend Engineer,LinkedIn,6,B.Tech CSE,"Node.js; TypeScript; PostgreSQL; AWS"
Meera Iyer,meera.iyer@example.com,+91 98111 44556,Hyderabad,ML Platform Engineer,Referral,5,M.Tech AI,"Python; PyTorch; Kubernetes; SQL"`;

export const BulkCsvImportModal: React.FC<BulkCsvImportModalProps> = ({
  open,
  onClose,
  onCommitted,
}) => {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [csvText, setCsvText] = useState('');
  const [duplicateStrategy, setDuplicateStrategy] = useState<'merge' | 'skip'>('merge');
  const [preview, setPreview] = useState<BulkImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const downloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nakshatara-candidates-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      notify('CSV file must be under 512 KB', 'error');
      return;
    }
    const text = await file.text();
    setCsvText(text);
    setPreview(null);
  };

  const runPreview = async () => {
    if (!csvText.trim()) {
      notify('Paste CSV rows or upload a .csv file first', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<BulkImportResult>('/api/hr/candidates/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csvText, mode: 'preview', duplicateStrategy }),
      });
      setPreview(res);
    } catch (err) {
      notify('Preview failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runCommit = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<BulkImportResult>('/api/hr/candidates/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csvText, mode: 'commit', duplicateStrategy }),
      });
      notify(
        'Bulk CSV import completed',
        'success',
        `${res.createdCount} created · ${res.mergedCount} merged · ${res.skippedCount} skipped`
      );
      setPreview(null);
      setCsvText('');
      onCommitted();
      onClose();
    } catch (err) {
      notify('Import failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#063B47]/50 backdrop-blur-xs">
      <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl bg-white dark:bg-[#0E1F27] border border-[#DCE7EE] shadow-2xl flex flex-col overflow-hidden">
        <header className="px-6 py-4 bg-[#063B47] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-[#F0C43C] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">Bulk CSV Candidate Import</h2>
              <p className="text-xs text-[#CFE3EA] truncate">
                Validate up to 250 rows with automatic duplicate detection & safe merge
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#E7F3F8] border border-[#CFE3EA] text-[#063B47] text-xs font-semibold cursor-pointer hover:opacity-90">
                <Upload className="w-3.5 h-3.5 text-[#0D6472]" />
                <span>Upload .csv</span>
                <input type="file" accept=".csv,text/csv" onChange={handleFile} className="sr-only" />
              </label>
              <button
                type="button"
                onClick={() => {
                  setCsvText(SAMPLE_CSV);
                  setPreview(null);
                }}
                className="px-3 py-2 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] text-xs font-semibold text-[#063B47]"
              >
                Load Sample Data
              </button>
              <button
                type="button"
                onClick={downloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] text-xs font-semibold text-[#0D6472]"
              >
                <Download className="w-3.5 h-3.5" /> Template
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <GitMerge className="w-3.5 h-3.5 text-[#0D6472]" />
              <span className="font-semibold text-[#526872]">On duplicate:</span>
              <select
                value={duplicateStrategy}
                onChange={(e) => setDuplicateStrategy(e.target.value as 'merge' | 'skip')}
                className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="merge">Merge skills & missing fields</option>
                <option value="skip">Skip duplicate rows</option>
              </select>
            </div>
          </div>

          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreview(null);
            }}
            placeholder="Paste CSV text with header row: name,email,phone,location,headline,source,experience,education,skills"
            className="w-full rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-3 text-xs font-mono leading-relaxed"
          />

          {preview && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-3">
                  <p className="text-[10px] font-bold uppercase text-[#526872]">Total Rows</p>
                  <p className="text-xl font-bold font-mono text-[#063B47]">{preview.totalRows}</p>
                </div>
                <div className="rounded-xl border border-[#BCEAD2] bg-[#E8F8F0] p-3">
                  <p className="text-[10px] font-bold uppercase text-[#146B41]">New</p>
                  <p className="text-xl font-bold font-mono text-[#146B41]">{preview.newCount}</p>
                </div>
                <div className="rounded-xl border border-[#F0D98A] bg-[#FFF8E1] p-3">
                  <p className="text-[10px] font-bold uppercase text-[#8A6204]">Duplicates</p>
                  <p className="text-xl font-bold font-mono text-[#8A6204]">{preview.duplicateCount}</p>
                </div>
                <div className="rounded-xl border border-[#F6C8C3] bg-[#FDECEA] p-3">
                  <p className="text-[10px] font-bold uppercase text-[#B42318]">Invalid</p>
                  <p className="text-xl font-bold font-mono text-[#B42318]">{preview.invalidCount}</p>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#DCE7EE]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F3F8FB] border-b border-[#DCE7EE] text-[#063B47]">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Candidate</th>
                      <th className="px-3 py-2">Email</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7F0F5] bg-white">
                    {preview.rows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="px-3 py-2 font-mono text-[#526872]">{r.rowNumber}</td>
                        <td className="px-3 py-2 font-semibold text-[#063B47]">{r.name || '—'}</td>
                        <td className="px-3 py-2 text-[#526872]">{r.email || '—'}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                              r.status === 'new'
                                ? 'bg-[#E8F8F0] text-[#146B41] border-[#BCEAD2]'
                                : r.status === 'duplicate'
                                ? 'bg-[#FFF8E1] text-[#8A6204] border-[#F0D98A]'
                                : 'bg-[#FDECEA] text-[#B42318] border-[#F6C8C3]'
                            }`}
                          >
                            {r.status === 'new' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <AlertTriangle className="w-3 h-3" />
                            )}
                            {r.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[#526872]">
                          {r.reason || `${r.skills.length} skill(s) · ${r.totalExperienceYears} yrs`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <footer className="px-6 py-4 border-t border-[#DCE7EE] bg-[#F8FBFD] flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#DCE7EE] bg-white text-xs font-semibold text-[#063B47]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !csvText.trim()}
            onClick={() => void runPreview()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold disabled:opacity-50"
          >
            {busy && !preview && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Validate & Preview
          </button>
          {preview && (preview.newCount > 0 || (preview.duplicateCount > 0 && duplicateStrategy === 'merge')) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runCommit()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D8F59] hover:bg-[#146B41] text-white text-xs font-semibold disabled:opacity-50"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Commit Import ({preview.newCount + (duplicateStrategy === 'merge' ? preview.duplicateCount : 0)})
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};
