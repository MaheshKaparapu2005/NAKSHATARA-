import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  Calculator,
  CheckCircle2,
  Clock,
  Cloud,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  History,
  Keyboard,
  Link2,
  Loader2,
  Lock,
  Mail,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from './ToastProvider';
import { ErrorState, LoadingSkeleton } from './StateViews';
import {
  deleteRubricFromCloud,
  fetchCloudNotifications,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  subscribeFirebaseAuth,
  syncClientLinkToCloud,
  syncDecisionToCloud,
  syncRubricToCloud,
} from '../firebaseSync';
import type {
  ClientReviewLinkRecord,
  InterviewHrReviewRecord,
  InterviewRecordingRecord,
  RubricTemplateRecord,
  ScoringWeightsConfig,
} from '../../shared/types.ts';

interface RecordingSummaryItem {
  id: string;
  candidateId: string;
  candidateName: string;
  jobTitle: string;
  clientName?: string;
  interviewType: string;
  recordingFormat: string;
  storageAvailable: boolean;
  fileSizeBytes: number;
  videoDurationSec: number;
  completionStatus: string;
  processingStatus: string;
  transcriptionStatus: string;
  aiAnalysisStatus: string;
  overallScore: number | null;
  hrDecision: string | null;
  createdAt: string;
}

interface ListPayload {
  kpis: {
    totalRecordings: number;
    mp4Ready: number;
    analysisCompleted: number;
    failedOrPending: number;
    avgScore: number | null;
  };
  weights: ScoringWeightsConfig;
  recordings: RecordingSummaryItem[];
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const HrInterviewIntelligenceCenter: React.FC = () => {
  const { apiFetch, token } = useAuth();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const [listData, setListData] = useState<ListPayload | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<InterviewRecordingRecord | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState('');
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [notifyingHr, setNotifyingHr] = useState(false);
  const [viewMode, setViewMode] = useState<'inspector' | 'compare'>('inspector');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zipMode, setZipMode] = useState<'internal' | 'client'>('internal');
  const [compareRecords, setCompareRecords] = useState<InterviewRecordingRecord[]>([]);
  const [loadingCompare, setLoadingCompare] = useState(false);

  const [showWeights, setShowWeights] = useState(false);
  const [weightsDraft, setWeightsDraft] = useState<ScoringWeightsConfig | null>(null);
  const [rubrics, setRubrics] = useState<RubricTemplateRecord[]>([]);
  const [selectedRubricId, setSelectedRubricId] = useState('');
  const [newRubricName, setNewRubricName] = useState('');
  const [newRubricClient, setNewRubricClient] = useState('');
  const [rescoring, setRescoring] = useState(false);

  const [showClientLinks, setShowClientLinks] = useState(false);
  const [clientLinks, setClientLinks] = useState<ClientReviewLinkRecord[]>([]);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkClientName, setLinkClientName] = useState('');
  const [linkTtlHours, setLinkTtlHours] = useState(72);
  const [linkPasscode, setLinkPasscode] = useState('');
  const [lastCreatedUrl, setLastCreatedUrl] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);

  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotifCount, setCloudNotifCount] = useState<number | null>(null);

  const [correctedTranscript, setCorrectedTranscript] = useState('');
  const [editingTranscript, setEditingTranscript] = useState(false);

  // Waveform & HR bookmarks state
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [bmLabel, setBmLabel] = useState('');
  const [bmCategory, setBmCategory] = useState<'strength' | 'concern' | 'follow_up' | 'highlight'>('highlight');
  const [bmSaving, setBmSaving] = useState(false);
  const bmInputRef = useRef<HTMLInputElement | null>(null);

  const [decision, setDecision] = useState<InterviewHrReviewRecord['decision']>('approve_next_round');
  const [reviewNotes, setReviewNotes] = useState('');

  const videoElRef = useRef<HTMLVideoElement | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<ListPayload>('/api/recordings/hr/list');
      setListData(res);
      setWeightsDraft(res.weights);
      setSelectedId((prev) => prev || res.recordings[0]?.id || '');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  const loadDetail = useCallback(
    async (id: string) => {
      if (!id) {
        setDetail(null);
        setPlaybackUrl('');
        return;
      }
      try {
        const res = await apiFetch<{ recording: InterviewRecordingRecord }>(`/api/recordings/hr/${id}`);
        setDetail(res.recording);
        setCorrectedTranscript(res.recording.transcript?.correctedTranscript || res.recording.transcript?.originalTranscript || '');
        if (res.recording.storageAvailable) {
          const tok = await apiFetch<{ url: string }>(`/api/recordings/hr/${id}/playback-token?mode=play`);
          setPlaybackUrl(tok.url);
        } else {
          setPlaybackUrl('');
        }
      } catch (err) {
        notify('Unable to load recording details', 'error', (err as Error).message);
      }
    },
    [apiFetch, notify]
  );

  const loadRubricsAndLinks = useCallback(async () => {
    try {
      const [rubRes, linkRes] = await Promise.all([
        apiFetch<{ rubrics: RubricTemplateRecord[] }>('/api/recordings/hr/rubrics/list'),
        apiFetch<{ links: ClientReviewLinkRecord[] }>('/api/recordings/hr/client-links/list'),
      ]);
      setRubrics(rubRes.rubrics);
      setClientLinks(linkRes.links);
    } catch {
      // keep existing state on transient error
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadList();
    void loadRubricsAndLinks();
  }, [loadList, loadRubricsAndLinks]);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((u) => {
      setCloudUser(u);
      if (u && u.emailVerified) {
        void fetchCloudNotifications()
          .then((items) => setCloudNotifCount(items.length))
          .catch(() => setCloudNotifCount(null));
      } else {
        setCloudNotifCount(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (pipelineRevision > 0) {
      void loadList();
      void loadRubricsAndLinks();
    }
  }, [pipelineRevision, loadList, loadRubricsAndLinks]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // Extract normalized audio waveform peaks from MP4 (with deterministic visual fallback)
  useEffect(() => {
    if (!playbackUrl) {
      setWaveformPeaks([]);
      return;
    }
    let cancelled = false;
    const makeFallback = (seedStr: string) =>
      Array.from({ length: 72 }, (_, i) => {
        const hash = Math.abs(Math.sin((i + 1) * 1.7 + seedStr.length * 0.43) * 0.55 + Math.cos((i + 3) * 0.41) * 0.3);
        return Math.max(0.14, Math.min(0.95, hash));
      });
    setWaveformPeaks(makeFallback(selectedId));

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    void (async () => {
      try {
        const resp = await fetch(playbackUrl);
        if (!resp.ok || cancelled) return;
        const buf = await resp.arrayBuffer();
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(buf);
        const ch = decoded.getChannelData(0);
        const bars = 72;
        const block = Math.max(1, Math.floor(ch.length / bars));
        const raw: number[] = [];
        for (let i = 0; i < bars; i++) {
          let sum = 0;
          const start = i * block;
          for (let j = 0; j < block; j++) sum += Math.abs(ch[start + j] || 0);
          raw.push(sum / block);
        }
        const max = Math.max(...raw, 0.001);
        if (!cancelled) {
          setWaveformPeaks(raw.map((v) => Math.max(0.1, Math.min(1, v / max))));
        }
        void ctx.close().catch(() => {});
      } catch {
        // Keep deterministic visual waveform fallback
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [playbackUrl, selectedId]);

  const seekTo = (sec: number) => {
    const el = videoElRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    void el.play().catch(() => {});
  };

  const handleSpeedChange = useCallback((speed: number) => {
    setPlaybackSpeed(speed);
    if (videoElRef.current) videoElRef.current.playbackRate = speed;
  }, []);

  // Keyboard shortcuts for rapid HR video review (ignored when typing in inputs/textareas/selects)
  useEffect(() => {
    if (viewMode !== 'inspector' || !playbackUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      const el = videoElRef.current;
      if (!el) return;
      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        if (el.paused) void el.play().catch(() => {});
        else el.pause();
      } else if (key === 'j' || e.key === 'ArrowLeft') {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 5);
      } else if (key === 'l' || e.key === 'ArrowRight') {
        e.preventDefault();
        el.currentTime = Math.min(el.duration || el.currentTime + 5, el.currentTime + 5);
      } else if (key === 'b') {
        e.preventDefault();
        bmInputRef.current?.focus();
      } else if (key === '1') {
        handleSpeedChange(0.75);
      } else if (key === '2') {
        handleSpeedChange(1);
      } else if (key === '3') {
        handleSpeedChange(1.25);
      } else if (key === '4') {
        handleSpeedChange(1.5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, playbackUrl, handleSpeedChange]);

  const handleAddBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || bmLabel.trim().length < 2) return;
    setBmSaving(true);
    try {
      const res = await apiFetch<{ bookmarks: NonNullable<InterviewRecordingRecord['bookmarks']> }>(
        `/api/recordings/hr/${encodeURIComponent(detail.id)}/bookmarks`,
        {
          method: 'POST',
          body: JSON.stringify({
            timestampSec: videoElRef.current?.currentTime ?? currentTimeSec,
            label: bmLabel.trim(),
            category: bmCategory,
          }),
        }
      );
      setDetail((prev) => (prev ? { ...prev, bookmarks: res.bookmarks } : prev));
      setBmLabel('');
      notify('Timeline bookmark pinned', 'success');
    } catch (err) {
      notify('Bookmark failed', 'error', (err as Error).message);
    } finally {
      setBmSaving(false);
    }
  };

  const handleDeleteBookmark = async (bookmarkId: string) => {
    if (!detail) return;
    try {
      const res = await apiFetch<{ bookmarks: NonNullable<InterviewRecordingRecord['bookmarks']> }>(
        `/api/recordings/hr/${encodeURIComponent(detail.id)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
        { method: 'DELETE' }
      );
      setDetail((prev) => (prev ? { ...prev, bookmarks: res.bookmarks } : prev));
    } catch (err) {
      notify('Could not delete bookmark', 'error', (err as Error).message);
    }
  };

  const handleDownload = async () => {
    if (!detail) return;
    try {
      const tok = await apiFetch<{ url: string }>(`/api/recordings/hr/${detail.id}/playback-token?mode=download`);
      const a = document.createElement('a');
      a.href = tok.url;
      a.download = `nakshatara-${detail.id}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify('Authorized MP4 download started', 'success');
      void loadDetail(detail.id);
    } catch (err) {
      notify('Download failed', 'error', (err as Error).message);
    }
  };

  const handleExportPdf = async (mode: 'internal' | 'client' = 'internal') => {
    if (!detail) return;
    setExportingPdf(true);
    try {
      const response = await fetch(
        `/api/recordings/hr/${encodeURIComponent(detail.id)}/report.pdf?mode=${mode}`,
        {
          method: 'GET',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (!response.ok) {
        let message = 'Unable to export PDF report.';
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // keep default error message
        }
        throw new Error(message);
      }
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const safeFilename =
        match?.[1] || `nakshatara-${mode === 'client' ? 'client-packet' : 'interview-report'}-${detail.id}.pdf`;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = safeFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      notify(mode === 'client' ? 'Redacted client PDF packet downloaded' : 'PDF performance report downloaded', 'success');
      void loadDetail(detail.id);
    } catch (err) {
      notify('PDF export failed', 'error', (err as Error).message);
    } finally {
      setExportingPdf(false);
    }
  };

  const toggleSelectForBulk = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleExportZip = async () => {
    const ids = selectedIds.length > 0 ? selectedIds : detail ? [detail.id] : [];
    if (ids.length === 0) {
      notify('Select at least one recording', 'warning');
      return;
    }
    setExportingZip(true);
    try {
      const response = await fetch('/api/recordings/hr/export-zip', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ recordingIds: ids, mode: zipMode }),
      });
      if (!response.ok) {
        let message = 'Unable to export ZIP bundle.';
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // keep default message
        }
        throw new Error(message);
      }
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const zipName = match?.[1] || `nakshatara-${zipMode}-reports.zip`;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      notify(`Exported ${ids.length} report(s) as ZIP bundle`, 'success');
      if (detail) void loadDetail(detail.id);
    } catch (err) {
      notify('ZIP export failed', 'error', (err as Error).message);
    } finally {
      setExportingZip(false);
    }
  };

  const handleNotifyHr = async () => {
    if (!detail) return;
    setNotifyingHr(true);
    try {
      const res = await apiFetch<{ notifiedCount: number; channelNote: string }>(
        `/api/recordings/hr/${detail.id}/notify-hr`,
        { method: 'POST' }
      );
      notify(`Shared with ${res.notifiedCount} HR/Admin member(s)`, 'success', res.channelNote);
      void loadDetail(detail.id);
    } catch (err) {
      notify('Notification failed', 'error', (err as Error).message);
    } finally {
      setNotifyingHr(false);
    }
  };

  const openComparison = useCallback(async () => {
    setViewMode('compare');
    if (!listData || listData.recordings.length === 0) {
      setCompareRecords([]);
      return;
    }
    const targetIds = (selectedIds.length >= 2 ? selectedIds : listData.recordings.map((r) => r.id)).slice(0, 4);
    setLoadingCompare(true);
    try {
      const results = await Promise.all(
        targetIds.map((id) =>
          apiFetch<{ recording: InterviewRecordingRecord }>(`/api/recordings/hr/${id}`).then((r) => r.recording)
        )
      );
      setCompareRecords(results);
    } catch (err) {
      notify('Could not load comparison data', 'error', (err as Error).message);
    } finally {
      setLoadingCompare(false);
    }
  }, [apiFetch, listData, notify, selectedIds]);

  const handleSaveWeights = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weightsDraft) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ weights: ScoringWeightsConfig }>('/api/recordings/hr/weights/config', {
        method: 'PUT',
        body: JSON.stringify(weightsDraft),
      });
      setWeightsDraft(res.weights);
      setShowWeights(false);
      notify('Evaluation weights updated', 'success');
      await loadList();
    } catch (err) {
      notify('Invalid weights', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRubricTemplate = async () => {
    if (!weightsDraft || newRubricName.trim().length < 2) {
      notify('Enter a rubric name', 'warning', 'Provide a descriptive template name before saving.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ rubric: RubricTemplateRecord }>('/api/recordings/hr/rubrics', {
        method: 'POST',
        body: JSON.stringify({
          name: newRubricName.trim(),
          clientName: newRubricClient.trim() || undefined,
          weights: weightsDraft,
        }),
      });
      setNewRubricName('');
      setNewRubricClient('');
      setSelectedRubricId(res.rubric.id);
      if (cloudUser) void syncRubricToCloud(res.rubric).catch(() => {});
      notify('Rubric template saved', 'success', `"${res.rubric.name}" is now reusable across recordings.`);
      await loadRubricsAndLinks();
    } catch (err) {
      notify('Could not save rubric', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRubric = async (id: string) => {
    try {
      await apiFetch(`/api/recordings/hr/rubrics/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (cloudUser) void deleteRubricFromCloud(id).catch(() => {});
      if (selectedRubricId === id) setSelectedRubricId('');
      notify('Rubric deleted', 'success');
      await loadRubricsAndLinks();
    } catch (err) {
      notify('Delete failed', 'error', (err as Error).message);
    }
  };

  const handleRescore = async () => {
    if (!detail) return;
    setRescoring(true);
    try {
      const res = await apiFetch<{ performanceScore: NonNullable<InterviewRecordingRecord['performanceScore']> }>(
        `/api/recordings/hr/${encodeURIComponent(detail.id)}/rescore`,
        {
          method: 'POST',
          body: JSON.stringify({ rubricId: selectedRubricId || undefined }),
        }
      );
      notify('Interview re-scored', 'success', `Updated weighted score: ${res.performanceScore.overallScore}/100`);
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      notify('Re-score unavailable', 'error', (err as Error).message);
    } finally {
      setRescoring(false);
    }
  };

  const handleCreateClientLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const ids = selectedIds.length > 0 ? selectedIds : detail ? [detail.id] : [];
    if (ids.length === 0) {
      notify('Select at least one recording', 'warning', 'Check one or more recordings in the queue to share.');
      return;
    }
    setCreatingLink(true);
    try {
      const res = await apiFetch<{
        link: ClientReviewLinkRecord;
        sharePath: string;
      }>('/api/recordings/hr/client-links', {
        method: 'POST',
        body: JSON.stringify({
          label: linkLabel.trim(),
          clientName: linkClientName.trim(),
          recordingIds: ids.slice(0, 10),
          ttlHours: linkTtlHours,
          passcode: linkPasscode.trim() || undefined,
        }),
      });
      const fullUrl = `${window.location.origin}${res.sharePath}`;
      setLastCreatedUrl(fullUrl);
      setLinkLabel('');
      setLinkClientName('');
      setLinkPasscode('');
      if (cloudUser) void syncClientLinkToCloud(res.link).catch(() => {});
      try {
        await navigator.clipboard.writeText(fullUrl);
        notify('Client share link copied', 'success', `Expires in ${linkTtlHours} hours (redacted view).`);
      } catch {
        notify('Client share link created', 'success', 'Copy the generated URL below.');
      }
      await loadRubricsAndLinks();
    } catch (err) {
      notify('Link creation failed', 'error', (err as Error).message);
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRevokeClientLink = async (id: string) => {
    try {
      await apiFetch(`/api/recordings/hr/client-links/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const target = clientLinks.find((l) => l.id === id);
      if (cloudUser && target) void syncClientLinkToCloud({ ...target, revoked: true }).catch(() => {});
      notify('Client share link revoked', 'success');
      await loadRubricsAndLinks();
    } catch (err) {
      notify('Revoke failed', 'error', (err as Error).message);
    }
  };

  const handleToggleCloudSync = async () => {
    setCloudBusy(true);
    try {
      if (cloudUser) {
        await signOutGoogleCloud();
        setCloudNotifCount(null);
        notify('Google Cloud Sync disconnected', 'success');
      } else {
        await signInWithGoogleCloud();
        const items = await fetchCloudNotifications();
        setCloudNotifCount(items.length);
        notify('Google Cloud Sync connected', 'success', `Synced ${items.length} cloud notification(s).`);
      }
    } catch (err) {
      notify('Cloud sync unavailable', 'error', (err as Error).message);
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSaveTranscript = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await apiFetch(`/api/recordings/hr/${detail.id}/transcript`, {
        method: 'POST',
        body: JSON.stringify({ correctedTranscript }),
      });
      setEditingTranscript(false);
      notify('Transcript correction saved (original preserved)', 'success');
      await loadDetail(detail.id);
    } catch (err) {
      notify('Could not save transcript', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    try {
      await apiFetch(`/api/recordings/hr/${detail.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes: reviewNotes.trim() || `HR recorded ${decision.replace(/_/g, ' ')}.` }),
      });
      if (cloudUser) {
        void syncDecisionToCloud({
          recordingId: detail.id,
          decision,
          notes: reviewNotes.trim() || `HR recorded ${decision.replace(/_/g, ' ')}.`,
        }).catch(() => {});
      }
      setReviewNotes('');
      notify('HR decision recorded', 'success');
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      notify('Decision failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await apiFetch(`/api/recordings/hr/${detail.id}/retry`, { method: 'POST' });
      notify('Pipeline retry triggered (existing MP4 preserved)', 'success');
      await loadDetail(detail.id);
    } catch (err) {
      notify('Retry failed', 'error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !listData) return <LoadingSkeleton rows={6} />;
  if (error || !listData) return <ErrorState message={error || 'Unable to load interview recordings.'} onRetry={() => void loadList()} />;

  const scoreChartData = detail?.performanceScore
    ? [
        { metric: 'Technical', score: detail.performanceScore.technicalScore },
        { metric: 'Correctness', score: detail.performanceScore.correctnessScore },
        { metric: 'Prob. Solving', score: detail.performanceScore.problemSolvingScore },
        { metric: 'Relevance', score: detail.performanceScore.relevanceScore },
        { metric: 'Completeness', score: detail.performanceScore.completenessScore },
        { metric: 'Clarity', score: detail.performanceScore.communicationScore },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#0D6472] text-xs font-mono uppercase font-semibold">
            <Video className="w-4 h-4" /> Complete MP4 Playback &amp; Evidence-Based Analytics
          </div>
          <h1 className="text-2xl font-bold text-[#063B47] mt-1">AI Interview Intelligence Center</h1>
          <p className="text-xs text-[#526872] mt-1 max-w-2xl">
            Watch verified MP4 interview recordings via short-lived authorized links, click any question or transcript segment to seek directly to that moment, review semantic rubric scores, and record human HR decisions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-lg border border-[#DCE7EE] overflow-hidden text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('inspector')}
              className={`px-3 py-2 ${viewMode === 'inspector' ? 'bg-[#063B47] text-white' : 'bg-white text-[#063B47] hover:bg-[#F3F8FB]'}`}
            >
              Session Inspector
            </button>
            <button
              type="button"
              onClick={() => void openComparison()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 ${viewMode === 'compare' ? 'bg-[#063B47] text-white' : 'bg-white text-[#063B47] hover:bg-[#F3F8FB]'}`}
            >
              <Columns2 className="w-3.5 h-3.5" /> Compare ({Math.min(4, selectedIds.length >= 2 ? selectedIds.length : listData.recordings.length)})
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowWeights((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
          >
            <Sliders className="w-3.5 h-3.5" /> Rubrics &amp; Weights
          </button>
          <button
            type="button"
            onClick={() => setShowClientLinks((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0D6472]/40 bg-[#E7F3F8]/70 text-xs font-semibold text-[#063B47] hover:bg-[#D5EAF2]"
          >
            <Link2 className="w-3.5 h-3.5 text-[#0D6472]" /> Client Links ({clientLinks.filter((l) => !l.revoked).length})
          </button>
          <button
            type="button"
            disabled={cloudBusy}
            onClick={() => void handleToggleCloudSync()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold ${
              cloudUser
                ? 'bg-[#E8F8F0] border-[#BCEAD2] text-[#146B41]'
                : 'border-[#DCE7EE] text-[#063B47] hover:bg-[#F3F8FB]'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            {cloudBusy
              ? 'Syncing…'
              : cloudUser
              ? `Cloud Sync${cloudNotifCount !== null ? ` (${cloudNotifCount})` : ''}`
              : 'Google Cloud Sync'}
          </button>
          <button
            type="button"
            onClick={() => {
              void loadList();
              void loadRubricsAndLinks();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Recordings', val: listData.kpis.totalRecordings, tone: 'text-[#063B47]' },
          { label: 'MP4 Verified', val: listData.kpis.mp4Ready, tone: 'text-[#0D6472]' },
          { label: 'Analysis Complete', val: listData.kpis.analysisCompleted, tone: 'text-[#1D8F59]' },
          { label: 'Pending / Failed', val: listData.kpis.failedOrPending, tone: listData.kpis.failedOrPending > 0 ? 'text-[#C93628]' : 'text-[#1D8F59]' },
          { label: 'Avg Weighted Score', val: listData.kpis.avgScore !== null ? `${listData.kpis.avgScore}/100` : '—', tone: 'text-[#063B47]' },
        ].map((k) => (
          <div key={k.label} className="glass-panel rounded-xl p-4">
            <p className="text-[11px] text-[#526872]">{k.label}</p>
            <p className={`font-mono text-2xl font-bold mt-1 tabular-nums ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Configurable Weights & Reusable Client Rubric Templates */}
      {showWeights && weightsDraft && (
        <div className="glass-panel rounded-2xl p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#063B47]">Scoring Weights &amp; Reusable Client Rubrics</h3>
              <p className="text-[11px] text-[#526872]">
                Apply saved client rubrics, save custom weight formulas (must total 100%), and re-score evaluated recordings instantly.
              </p>
            </div>
          </div>

          {rubrics.length > 0 && (
            <div className="space-y-2">
              <p className="font-semibold text-[#063B47]">Saved Rubric Templates</p>
              <div className="flex flex-wrap gap-2">
                {rubrics.map((r) => (
                  <div
                    key={r.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${
                      selectedRubricId === r.id
                        ? 'bg-[#E7F3F8] border-[#063B47] text-[#063B47]'
                        : 'bg-[#F3F8FB] border-[#DCE7EE] text-[#0C232B]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRubricId(r.id);
                        setWeightsDraft({ ...r.weights });
                      }}
                      className="font-semibold hover:text-[#0D6472]"
                    >
                      {r.name}
                      {r.clientName ? ` · ${r.clientName}` : ''}
                    </button>
                    {r.id !== 'rubric_standard_tech' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteRubric(r.id)}
                        className="text-[#C93628] hover:opacity-75"
                        title="Delete rubric"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSaveWeights} className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {Object.entries(weightsDraft).map(([k, v]) => (
                <label key={k} className="space-y-1">
                  <span className="font-semibold text-[#526872] capitalize">{k.replace(/([A-Z])/g, ' $1')} %</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={v}
                    onChange={(e) => setWeightsDraft({ ...weightsDraft, [k]: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-1.5 font-mono"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E7F0F5]">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={newRubricName}
                  onChange={(e) => setNewRubricName(e.target.value)}
                  placeholder="New rubric name (e.g. Cloud SRE)"
                  className="rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5 w-48"
                />
                <input
                  value={newRubricClient}
                  onChange={(e) => setNewRubricClient(e.target.value)}
                  placeholder="Client (optional)"
                  className="rounded-lg border border-[#DCE7EE] bg-white px-3 py-1.5 w-36"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveRubricTemplate()}
                  className="px-3 py-1.5 rounded-lg border border-[#0D6472]/40 bg-[#E7F3F8] text-[#063B47] font-semibold hover:bg-[#D5EAF2]"
                >
                  Save as Rubric Template
                </button>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowWeights(false)} className="px-3 py-1.5 rounded-lg border border-[#DCE7EE]">
                  Close
                </button>
                <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg bg-[#063B47] text-white font-bold">
                  Apply as Active Weights
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Expiring Redacted Client Share Links Manager */}
      {showClientLinks && (
        <div className="glass-panel rounded-2xl p-6 space-y-4 text-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#063B47]">Expiring Redacted Client Shortlist Links</h3>
              <p className="text-[11px] text-[#526872]">
                Generate time-limited links showing redacted candidate refs, rubric scores, and MP4 playback (never emails, internal HR notes, or decisions). Selected queue count:{' '}
                <strong>{selectedIds.length || (detail ? 1 : 0)}</strong>.
              </p>
            </div>
            <button type="button" onClick={() => setShowClientLinks(false)} className="px-3 py-1 rounded-lg border border-[#DCE7EE]">
              Close
            </button>
          </div>

          <form onSubmit={handleCreateClientLink} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <label className="md:col-span-3 space-y-1">
              <span className="font-semibold text-[#526872]">Shortlist Label</span>
              <input
                required
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder="Backend Finalists — Batch 1"
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
              />
            </label>
            <label className="md:col-span-3 space-y-1">
              <span className="font-semibold text-[#526872]">Client Name</span>
              <input
                required
                value={linkClientName}
                onChange={(e) => setLinkClientName(e.target.value)}
                placeholder="Nordic Cloud Systems"
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
              />
            </label>
            <label className="md:col-span-2 space-y-1">
              <span className="font-semibold text-[#526872]">Expires After</span>
              <select
                value={linkTtlHours}
                onChange={(e) => setLinkTtlHours(Number(e.target.value))}
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2"
              >
                <option value={24}>24 hours</option>
                <option value={72}>72 hours</option>
                <option value={168}>7 days</option>
              </select>
            </label>
            <label className="md:col-span-2 space-y-1">
              <span className="font-semibold text-[#526872]">Passcode (optional)</span>
              <input
                type="password"
                value={linkPasscode}
                onChange={(e) => setLinkPasscode(e.target.value)}
                placeholder="4+ chars"
                className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2 font-mono"
              />
            </label>
            <button
              type="submit"
              disabled={creatingLink || (selectedIds.length === 0 && !detail)}
              className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white font-bold disabled:opacity-50"
            >
              {creatingLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              Create Link
            </button>
          </form>

          {lastCreatedUrl && (
            <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[#146B41] truncate flex-1">{lastCreatedUrl}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(lastCreatedUrl).then(() => notify('Copied share link', 'success'));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#BCEAD2] font-semibold text-[#146B41]"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
                <a
                  href={lastCreatedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#146B41] text-white font-semibold"
                >
                  <ExternalLink className="w-3 h-3" /> Open
                </a>
              </div>
            </div>
          )}

          {clientLinks.length === 0 ? (
            <p className="text-[11px] text-[#526872] py-2">No client review links created yet.</p>
          ) : (
            <div className="space-y-2 max-h-[240px] overflow-y-auto">
              {clientLinks.map((lnk) => {
                const expired = Date.now() > new Date(lnk.expiresAt).getTime();
                return (
                  <div key={lnk.id} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold text-[#063B47] inline-flex items-center gap-1.5 flex-wrap">
                        {lnk.passcodeProtected && (
                          <span title="Passcode protected" className="inline-flex items-center text-[#0D6472]">
                            <Lock className="w-3.5 h-3.5" />
                          </span>
                        )}
                        {lnk.label} <span className="font-normal text-[#526872]">· {lnk.clientName}</span>
                      </p>
                      <p className="font-mono text-[10px] text-[#526872]">
                        {lnk.recordingIds.length} candidate(s) · Expires {new Date(lnk.expiresAt).toLocaleString()} ·{' '}
                        <span className={lnk.revoked || expired ? 'text-[#C93628]' : 'text-[#1D8F59]'}>
                          {lnk.revoked ? 'REVOKED' : expired ? 'EXPIRED' : 'ACTIVE'}
                        </span>
                      </p>
                      {lnk.feedback.length > 0 && (
                        <p className="text-[11px] text-[#0D6472]">
                          Feedback ({lnk.feedback.length}):{' '}
                          {lnk.feedback
                            .slice(0, 3)
                            .map((f) => `${f.candidateRef} → ${f.response.replace(/_/g, ' ')}`)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    {!lnk.revoked && !expired && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeClientLink(lnk.id)}
                        className="px-3 py-1 rounded-lg border border-[#F6C8C3] text-[#C93628] font-semibold hover:bg-[#FDECEA]"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Candidate Comparison View */}
      {viewMode === 'compare' && (
        <div className="glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#063B47]">Side-by-Side Candidate Interview Comparison</h2>
              <p className="text-xs text-[#526872]">
                Select 2–4 recordings from the queue to compare rubric dimensions, weighted overall scores, strengths, and HR decisions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void openComparison()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh Comparison
            </button>
          </div>
          {loadingCompare ? (
            <LoadingSkeleton rows={4} />
          ) : compareRecords.length === 0 ? (
            <p className="text-xs text-[#526872] py-8 text-center">
              No recorded interviews are available to compare yet.
            </p>
          ) : (
            <>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={['Technical', 'Correctness', 'Prob. Solving', 'Relevance', 'Completeness', 'Clarity'].map((metric, idx) => {
                      const row: Record<string, string | number> = { metric };
                      compareRecords.forEach((rec, i) => {
                        const ps = rec.aiAnalysisStatus === 'completed' ? rec.performanceScore : undefined;
                        const val = ps
                          ? [ps.technicalScore, ps.correctnessScore, ps.problemSolvingScore, ps.relevanceScore, ps.completenessScore, ps.communicationScore][idx]
                          : 0;
                        row[`c${i}`] = val;
                      });
                      return row;
                    })}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                    <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#526872' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#526872' }} />
                    <Tooltip />
                    <Legend />
                    {compareRecords.map((rec, i) => (
                      <Bar
                        key={rec.id}
                        dataKey={`c${i}`}
                        name={rec.candidateName}
                        fill={['#063B47', '#2BB673', '#2896E6', '#F0C43C'][i % 4]}
                        radius={[4, 4, 0, 0]}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#DCE7EE] text-[#526872]">
                      <th className="py-2 pr-3 font-semibold">Metric</th>
                      {compareRecords.map((rec) => (
                        <th key={rec.id} className="py-2 px-3 font-bold text-[#063B47] min-w-[160px]">
                          {rec.candidateName}
                          <div className="text-[10px] font-normal text-[#526872]">{rec.jobTitle}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7F0F5]">
                    <tr>
                      <td className="py-2.5 pr-3 font-semibold text-[#526872]">Weighted Score</td>
                      {compareRecords.map((rec) => (
                        <td key={rec.id} className="py-2.5 px-3 font-mono font-bold text-[#1D8F59]">
                          {rec.performanceScore ? `${rec.performanceScore.overallScore}/100` : 'Pending'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-3 font-semibold text-[#526872]">Duration</td>
                      {compareRecords.map((rec) => (
                        <td key={rec.id} className="py-2.5 px-3 font-mono">{fmt(rec.videoDurationSec)}</td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-3 font-semibold text-[#526872]">Strengths</td>
                      {compareRecords.map((rec) => (
                        <td key={rec.id} className="py-2.5 px-3 text-[11px] text-[#0C232B]">
                          {rec.performanceScore?.strengths.slice(0, 2).join(' · ') || '—'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-3 font-semibold text-[#526872]">HR Decision</td>
                      {compareRecords.map((rec) => (
                        <td key={rec.id} className="py-2.5 px-3 font-mono text-[11px] uppercase text-[#0D6472]">
                          {rec.hrReview ? rec.hrReview.decision.replace(/_/g, ' ') : 'Pending'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-3 font-semibold text-[#526872]">Action</td>
                      {compareRecords.map((rec) => (
                        <td key={rec.id} className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(rec.id);
                              setViewMode('inspector');
                            }}
                            className="text-[#0D6472] font-semibold hover:underline"
                          >
                            Open Recording
                          </button>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Main Split View */}
      {viewMode === 'inspector' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Session Queue + Bulk ZIP Bundle Controls */}
        <div className="xl:col-span-4 glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-[#063B47]">Interview Recordings ({listData.recordings.length})</h3>
            {listData.recordings.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length === listData.recordings.length
                      ? []
                      : listData.recordings.slice(0, 25).map((r) => r.id)
                  )
                }
                className="text-[11px] font-semibold text-[#0D6472] hover:underline"
              >
                {selectedIds.length === listData.recordings.length ? 'Clear' : 'Select All'}
              </button>
            )}
          </div>
          {listData.recordings.length > 0 && (
            <div className="flex items-center gap-1.5 px-1">
              <select
                value={zipMode}
                onChange={(e) => setZipMode(e.target.value as 'internal' | 'client')}
                aria-label="ZIP export mode"
                className="rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-2 py-1.5 text-[11px] font-semibold text-[#063B47]"
              >
                <option value="internal">Internal PDFs</option>
                <option value="client">Client Redacted</option>
              </select>
              <button
                type="button"
                disabled={exportingZip || (selectedIds.length === 0 && !detail)}
                onClick={() => void handleExportZip()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-[11px] font-semibold disabled:opacity-50"
              >
                {exportingZip ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
                Export ZIP ({selectedIds.length || (detail ? 1 : 0)})
              </button>
            </div>
          )}
          {listData.recordings.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#526872] space-y-2">
              <Video className="w-8 h-8 mx-auto text-[#8DA0AA]" />
              <p className="font-semibold text-[#063B47]">No recorded interviews yet</p>
              <p>When a candidate completes a session in <strong>Recorded AI Interview</strong>, the verified MP4 video, transcript, and question-wise evaluation appear here automatically.</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {listData.recordings.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-start gap-2.5 rounded-xl p-3 border transition-colors ${
                    selectedId === r.id ? 'bg-[#E7F3F8] border-[#063B47]' : 'bg-[#F3F8FB] border-[#DCE7EE] hover:border-[#0D6472]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(r.id)}
                    onChange={() => toggleSelectForBulk(r.id)}
                    aria-label={`Select ${r.candidateName} for comparison or ZIP export`}
                    className="mt-1 shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className="flex-1 text-left space-y-1 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#063B47] truncate">{r.candidateName}</span>
                      <span className="font-mono text-xs font-bold text-[#1D8F59]">{r.overallScore !== null ? `${r.overallScore}/100` : '—'}</span>
                    </div>
                    <p className="text-[11px] text-[#526872] truncate">{r.jobTitle}</p>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#0D6472]">
                      <span>{r.recordingFormat.toUpperCase()} · {fmt(r.videoDurationSec)}</span>
                      <span className="uppercase">{r.aiAnalysisStatus}</span>
                    </div>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Detailed Video + Analytics Inspector */}
        <div className="xl:col-span-8 space-y-5">
          {!detail ? (
            <div className="glass-panel rounded-2xl p-10 text-center text-xs text-[#526872]">
              Select a recording from the queue to inspect MP4 playback, synchronized transcript, question-wise AI evaluation, and quality diagnostics.
            </div>
          ) : (
            <>
              {/* Overview & MP4 Video Player */}
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#063B47]">{detail.candidateName}</h2>
                    <p className="text-xs text-[#526872]">{detail.jobTitle} · {detail.interviewType} · {new Date(detail.recordingStartTime).toLocaleString()}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => void handleExportPdf('internal')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#063B47] text-white text-xs font-semibold hover:bg-[#0D6472] disabled:opacity-60"
                    >
                      {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                      {exportingPdf ? 'Generating…' : 'Export PDF'}
                    </button>
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => void handleExportPdf('client')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D8F59] text-white text-xs font-semibold hover:bg-[#146B41] disabled:opacity-60"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Client PDF (Redacted)
                    </button>
                    <button
                      type="button"
                      disabled={notifyingHr}
                      onClick={() => void handleNotifyHr()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0D6472]/40 text-xs font-semibold text-[#063B47] hover:bg-[#E7F3F8] disabled:opacity-60"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#0D6472]" /> {notifyingHr ? 'Sending…' : 'Notify HR Team'}
                    </button>
                    {detail.storageAvailable && (
                      <button type="button" onClick={() => void handleDownload()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE7EE] text-xs font-semibold text-[#063B47] hover:bg-[#F3F8FB]">
                        <Download className="w-3.5 h-3.5" /> Download MP4
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={rescoring || detail.questionEvaluations.length === 0}
                      onClick={() => void handleRescore()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0D6472]/40 bg-[#E7F3F8] text-[#063B47] text-xs font-semibold hover:bg-[#D5EAF2] disabled:opacity-50"
                      title="Re-calculate weighted score using active weights or selected rubric template"
                    >
                      {rescoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Calculator className="w-3.5 h-3.5 text-[#0D6472]" />}
                      Re-Score Now
                    </button>
                    <button type="button" disabled={busy} onClick={() => void handleRetry()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F0C43C] text-[#063B47] text-xs font-bold">
                      <RefreshCw className="w-3.5 h-3.5" /> Retry Analysis
                    </button>
                  </div>
                </div>

                {detail.lastError && (
                  <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-3 text-xs text-[#8A6204] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> {detail.lastError}
                  </div>
                )}

                {playbackUrl ? (
                  <div className="space-y-2">
                    <video
                      ref={videoElRef}
                      src={playbackUrl}
                      controls
                      onTimeUpdate={(e) => setCurrentTimeSec((e.target as HTMLVideoElement).currentTime)}
                      className="w-full rounded-xl bg-black max-h-[380px]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#526872]">
                      <span>Current Position: {fmt(currentTimeSec)} / {fmt(detail.videoDurationSec)}</span>
                      <div className="flex items-center gap-1.5">
                        <span>Speed:</span>
                        {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => handleSpeedChange(sp)}
                            className={`px-2 py-0.5 rounded border ${playbackSpeed === sp ? 'bg-[#063B47] text-white border-[#063B47]' : 'border-[#DCE7EE]'}`}
                          >
                            {sp}×
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Interactive Audio Waveform Timeline & HR Bookmarks */}
                    <div className="rounded-xl border border-[#DCE7EE] bg-[#F3F8FB] p-3.5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#063B47] inline-flex items-center gap-1.5">
                          <Bookmark className="w-3.5 h-3.5 text-[#0D6472]" /> Audio Waveform &amp; HR Bookmarks
                        </span>
                        <span className="text-[10px] font-mono text-[#526872] inline-flex items-center gap-1">
                          <Keyboard className="w-3 h-3" /> Space Play · J/L ±5s · B Pin · 1–4 Speed
                        </span>
                      </div>

                      <div className="relative h-14 rounded-lg bg-white border border-[#DCE7EE] px-2 flex items-center gap-[2px] overflow-hidden">
                        {waveformPeaks.map((amp, i) => {
                          const dur = Math.max(1, detail.videoDurationSec);
                          const barSec = (i / Math.max(1, waveformPeaks.length)) * dur;
                          const played = barSec <= currentTimeSec;
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => seekTo(barSec)}
                              title={`Jump to ${fmt(barSec)}`}
                              className="flex-1 h-full flex items-center justify-center group"
                            >
                              <span
                                className={`w-full rounded-full transition-colors ${
                                  played ? 'bg-[#0D6472]' : 'bg-[#CFE3EA] group-hover:bg-[#54A7B6]'
                                }`}
                                style={{ height: `${Math.round(amp * 82)}%` }}
                              />
                            </button>
                          );
                        })}
                        {(detail.bookmarks || []).map((bm) => {
                          const dur = Math.max(1, detail.videoDurationSec);
                          const leftPct = Math.max(0, Math.min(98, (bm.timestampSec / dur) * 100));
                          const pinColor =
                            bm.category === 'strength'
                              ? 'bg-[#2BB673]'
                              : bm.category === 'concern'
                              ? 'bg-[#E94B3C]'
                              : bm.category === 'follow_up'
                              ? 'bg-[#F0C43C]'
                              : 'bg-[#2896E6]';
                          return (
                            <button
                              key={bm.id}
                              type="button"
                              onClick={() => seekTo(bm.timestampSec)}
                              title={`${fmt(bm.timestampSec)} — ${bm.label}`}
                              style={{ left: `${leftPct}%` }}
                              className={`absolute top-0 bottom-0 w-1 ${pinColor} opacity-85 hover:opacity-100`}
                            />
                          );
                        })}
                      </div>

                      <form onSubmit={handleAddBookmark} className="flex flex-wrap items-center gap-2">
                        <input
                          ref={bmInputRef}
                          value={bmLabel}
                          onChange={(e) => setBmLabel(e.target.value)}
                          placeholder={`Pin note at ${fmt(currentTimeSec)}…`}
                          className="flex-1 min-w-[160px] rounded-lg border border-[#DCE7EE] bg-white px-2.5 py-1.5 text-[11px]"
                        />
                        <select
                          value={bmCategory}
                          onChange={(e) => setBmCategory(e.target.value as 'strength' | 'concern' | 'follow_up' | 'highlight')}
                          className="rounded-lg border border-[#DCE7EE] bg-white px-2 py-1.5 text-[11px]"
                        >
                          <option value="highlight">Highlight</option>
                          <option value="strength">Strength</option>
                          <option value="concern">Concern</option>
                          <option value="follow_up">Follow-Up</option>
                        </select>
                        <button
                          type="submit"
                          disabled={bmSaving || bmLabel.trim().length < 2}
                          className="px-3 py-1.5 rounded-lg bg-[#063B47] text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {bmSaving ? 'Pinning…' : 'Pin Bookmark'}
                        </button>
                      </form>

                      {(detail.bookmarks || []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {(detail.bookmarks || []).map((bm) => (
                            <span
                              key={bm.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#DCE7EE] text-[11px]"
                            >
                              <button
                                type="button"
                                onClick={() => seekTo(bm.timestampSec)}
                                className="font-mono font-bold text-[#0D6472] hover:underline"
                              >
                                {fmt(bm.timestampSec)}
                              </button>
                              <span className="text-[#063B47]">{bm.label}</span>
                              <button
                                type="button"
                                onClick={() => void handleDeleteBookmark(bm.id)}
                                className="text-[#93AAB5] hover:text-[#C93628]"
                                title="Delete bookmark"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-6 text-center text-xs text-[#526872]">
                    MP4 file is currently {detail.processingStatus}. Once finalized, authorized playback activates here.
                  </div>
                )}

                {/* Video & Audio Quality Telemetry */}
                {detail.videoMetadata && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#E7F0F5]">
                    <div className="rounded-lg bg-[#F3F8FB] p-2.5">
                      <p className="text-[10px] font-mono text-[#526872]">FORMAT / CODEC</p>
                      <p className="font-mono font-bold text-[#063B47]">{detail.videoMetadata.videoCodec || '—'} / {detail.audioMetadata?.audioCodec || '—'}</p>
                    </div>
                    <div className="rounded-lg bg-[#F3F8FB] p-2.5">
                      <p className="text-[10px] font-mono text-[#526872]">RESOLUTION</p>
                      <p className="font-mono font-bold text-[#063B47]">{detail.videoMetadata.width}×{detail.videoMetadata.height} ({detail.videoMetadata.fps}fps)</p>
                    </div>
                    <div className="rounded-lg bg-[#F3F8FB] p-2.5">
                      <p className="text-[10px] font-mono text-[#526872]">INTEGRITY</p>
                      <p className="font-bold text-[#1D8F59] flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> {detail.videoMetadata.integrityVerified ? 'Verified MP4' : 'Pending'}</p>
                    </div>
                    <div className="rounded-lg bg-[#F3F8FB] p-2.5">
                      <p className="text-[10px] font-mono text-[#526872]">AUDIO QUALITY</p>
                      <p className="font-bold text-[#063B47] capitalize">{detail.audioMetadata?.audibilityLabel || 'unknown'}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Overall Weighted Performance Scores (never displayed if analysis incomplete) */}
              {detail.aiAnalysisStatus === 'completed' && detail.performanceScore && (
                <div className="glass-panel rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#063B47]">Overall Weighted Candidate Performance</h3>
                      <p className="text-[11px] text-[#526872]">{detail.performanceScore.evidenceNote}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-mono text-[#526872]">WEIGHTED SCORE</p>
                      <p className="font-mono text-3xl font-bold text-[#1D8F59]">{detail.performanceScore.overallScore}/100</p>
                    </div>
                  </div>
                  <div className="h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={scoreChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E7F0F5" />
                        <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#526872' }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#526872' }} />
                        <Tooltip />
                        <Bar dataKey="score" fill="#0D6472" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-xs text-[#0C232B]">{detail.performanceScore.executiveSummary}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] p-3.5 space-y-1">
                      <p className="font-bold text-[#146B41]">Strengths (Evidence-Based)</p>
                      {detail.performanceScore.strengths.map((s, i) => <p key={i}>• {s}</p>)}
                    </div>
                    <div className="rounded-xl bg-[#FFF8E1] border border-[#F0D98A] p-3.5 space-y-1">
                      <p className="font-bold text-[#8A6204]">Improvement Areas</p>
                      {detail.performanceScore.weaknesses.map((w, i) => <p key={i}>• {w}</p>)}
                    </div>
                  </div>
                </div>
              )}

              {/* Embedded Code Challenge Submission (when submitted) */}
              {detail.codeSubmission && (
                <div className="glass-panel rounded-2xl p-6 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#063B47]">Embedded Code Challenge Submission</h3>
                    <span className="font-mono text-[10px] uppercase font-bold text-[#0D6472] bg-[#E7F3F8] px-2 py-0.5 rounded">
                      {detail.codeSubmission.language}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#526872]">{detail.codeSubmission.prompt}</p>
                  <pre className="rounded-xl bg-[#041D27] text-[#E6F7F4] font-mono text-[11px] leading-relaxed p-4 overflow-x-auto">
                    <code>{detail.codeSubmission.code}</code>
                  </pre>
                </div>
              )}

              {/* Question-by-Question Analysis with Timestamp Seeking */}
              {detail.questionEvaluations.length > 0 && (
                <div className="glass-panel rounded-2xl p-6 space-y-4">
                  <h3 className="text-sm font-bold text-[#063B47]">Question-by-Question Analysis ({detail.questionEvaluations.length})</h3>
                  <div className="space-y-3">
                    {detail.questionEvaluations.map((q) => (
                      <div key={q.questionNumber} className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-bold text-[#0D6472]">
                            Q{q.questionNumber} · {q.category.toUpperCase()} · {q.difficulty.toUpperCase()}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => seekTo(q.startSec)}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#063B47] text-white font-mono text-[10px]"
                            >
                              <Play className="w-2.5 h-2.5" /> Jump to {fmt(q.startSec)}
                            </button>
                            <span className="font-mono font-bold text-[#1D8F59]">{q.totalScore}/100</span>
                          </div>
                        </div>
                        <p className="font-semibold text-[#063B47]">{q.originalQuestion}</p>
                        <p className="text-[#0C232B] bg-white rounded-lg p-2.5 border border-[#E7F0F5]"><strong>Transcript:</strong> {q.candidateTranscript}</p>
                        <p className="text-[#526872]">{q.feedback}</p>
                        {q.missingConcepts.length > 0 && (
                          <p className="text-[#A67806]"><strong>Missing concepts:</strong> {q.missingConcepts.join(', ')}</p>
                        )}
                        {q.suggestedAnswer && (
                          <p className="text-[#0D6472]"><strong>Expected answer guidance:</strong> {q.suggestedAnswer}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Synchronized Transcript Viewer + HR Correction */}
              {detail.transcript && (
                <div className="glass-panel rounded-2xl p-6 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><FileText className="w-4 h-4 text-[#0D6472]" /> Synchronized Transcript ({detail.transcript.confidenceLabel})</h3>
                    <button type="button" onClick={() => setEditingTranscript((v) => !v)} className="text-[#0D6472] font-semibold hover:underline">
                      {editingTranscript ? 'Cancel Edit' : 'Correct Transcript'}
                    </button>
                  </div>
                  {editingTranscript ? (
                    <div className="space-y-2">
                      <textarea rows={6} value={correctedTranscript} onChange={(e) => setCorrectedTranscript(e.target.value)} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] p-3" />
                      <button type="button" disabled={busy} onClick={() => void handleSaveTranscript()} className="px-4 py-1.5 rounded-lg bg-[#2BB673] text-white font-bold">
                        Save Correction (Preserve Original)
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
                      {detail.transcript.segments.map((seg) => {
                        const isActive = currentTimeSec >= seg.startSec && currentTimeSec <= Math.max(seg.endSec, seg.startSec + 2);
                        return (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() => seekTo(seg.startSec)}
                            className={`w-full text-left rounded-lg p-2.5 border transition-colors ${
                              isActive ? 'bg-[#FFF8E1] border-[#F0C43C]' : 'bg-[#F3F8FB] border-transparent hover:border-[#DCE7EE]'
                            }`}
                          >
                            <span className="font-mono text-[10px] text-[#0D6472] mr-2">[{fmt(seg.startSec)}] {seg.speaker.toUpperCase()}</span>
                            <span className="text-[#0C232B]">{seg.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Authenticity Timeline + Human HR Decision Panel */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="glass-panel rounded-2xl p-5 space-y-2.5 text-xs">
                  <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><Clock className="w-4 h-4 text-[#0D6472]" /> Session Timeline</h3>
                  <div className="space-y-1.5 max-h-[240px] overflow-y-auto">
                    {detail.timelineEvents.map((ev) => (
                      <button key={ev.id} type="button" onClick={() => seekTo(ev.timestampSec)} className="w-full text-left flex items-center gap-2 py-1 hover:text-[#0D6472]">
                        <span className="font-mono text-[10px] text-[#0D6472] w-11 shrink-0">{fmt(ev.timestampSec)}</span>
                        <span>{ev.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <form onSubmit={handleSaveReview} className="glass-panel rounded-2xl p-5 space-y-3 text-xs border border-[#0D6472]/30">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><UserCheck className="w-4 h-4 text-[#0D6472]" /> Final Human HR Decision</h3>
                    {detail.hrReview && <span className="font-mono text-[10px] font-bold uppercase text-[#1D8F59]">{detail.hrReview.decision.replace(/_/g, ' ')}</span>}
                  </div>
                  <select value={decision} onChange={(e) => setDecision(e.target.value as InterviewHrReviewRecord['decision'])} className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2">
                    <option value="approve_next_round">Approve for Next Round</option>
                    <option value="submit_to_client">Submit Candidate to Client</option>
                    <option value="request_another_interview">Request Another Interview</option>
                    <option value="hold">Hold Candidate</option>
                    <option value="reject_documented">Reject (Documented Reason)</option>
                  </select>
                  <textarea rows={2} value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} placeholder="Enter documented HR decision rationale..." className="w-full rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] px-3 py-2" required />
                  <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2BB673] text-white font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Save HR Decision
                  </button>
                </form>
              </div>

              {/* Access Audit Log */}
              <div className="glass-panel rounded-2xl p-5 space-y-2 text-xs">
                <h3 className="text-sm font-bold text-[#063B47] flex items-center gap-2"><History className="w-4 h-4 text-[#526872]" /> Recording Access Audit Log ({detail.accessLogs.length})</h3>
                {detail.accessLogs.slice(0, 8).map((l) => (
                  <p key={l.id} className="text-[11px] text-[#526872]">
                    <span className="font-mono">{new Date(l.accessedAt).toLocaleString()}</span> · <strong className="text-[#063B47]">{l.actorName}</strong> · <span className="font-mono uppercase text-[#0D6472]">{l.action}</span> — {l.reason}
                  </p>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
