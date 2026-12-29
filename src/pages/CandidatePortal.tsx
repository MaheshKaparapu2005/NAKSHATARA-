import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Compass,
  Download,
  FileSignature,
  FileText,
  Gift,
  Globe2,
  LayoutDashboard,
  MessageSquare,
  Mic,
  RefreshCw,
  Shield,
  ShieldCheck,
  User,
  Video,
  X,
} from 'lucide-react';
import { downloadInterviewIcs } from '../utils/ics';
import { PortalShell, type NavItem } from '../components/PortalShell';
import { ErrorState, LoadingSkeleton, PermissionDeniedState, StatusLabel } from '../components/StateViews';
import { MockInterviewRoom } from '../components/MockInterviewRoom';
import { VideoPracticeRoom } from '../components/VideoPracticeRoom';
import { ProctoredAiInterviewRoom } from '../components/ProctoredAiInterviewRoom';
import { RecordedAiInterviewRoom } from '../components/RecordedAiInterviewRoom';
import { SkillGapRoadmap } from '../components/SkillGapRoadmap';
import { LiveMessagingHub } from '../components/LiveMessagingHub';
import { CandidateAssistantBot } from '../components/CandidateAssistantBot';
import { CandidateEligibilitySelfService } from '../components/GlobalEligibilityModule';
import { ApplicationTimelineModal, CandidateResumeCoach } from '../components/CandidateResumeCoach';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from '../components/ToastProvider';
import type {
  CandidateApplicationView,
  CandidateSelfView,
  NotificationItem,
  Offer,
} from '../../shared/types.ts';

const CANDIDATE_NAV: NavItem[] = [
  { label: 'Dashboard', path: '/candidate', icon: LayoutDashboard, section: 'My Workspace' },
  { label: 'Profile & Resume', path: '/candidate/profile', icon: User, section: 'My Workspace' },
  { label: 'Discover Jobs', path: '/candidate/jobs', icon: Briefcase, section: 'My Workspace' },
  { label: 'My Applications', path: '/candidate/applications', icon: FileText, section: 'My Workspace' },
  { label: 'Interviews', path: '/candidate/interviews', icon: Calendar, section: 'Interviews & Prep' },
  { label: 'Recorded AI Interview', path: '/candidate/recorded-interview', icon: Video, section: 'Interviews & Prep' },
  { label: 'Proctored AI Interview', path: '/candidate/proctored-interview', icon: ShieldCheck, section: 'Interviews & Prep' },
  { label: 'AI Mock Interview', path: '/candidate/mock-interview', icon: Mic, section: 'Interviews & Prep' },
  { label: 'Assessments', path: '/candidate/assessments', icon: ClipboardList, section: 'Interviews & Prep' },
  { label: 'Skill-Gap Roadmap', path: '/candidate/roadmap', icon: Compass, section: 'Career & Support' },
  { label: 'AI Career Assistant', path: '/candidate/assistant', icon: MessageSquare, section: 'Career & Support' },
  { label: 'Live Messages', path: '/candidate/messages', icon: MessageSquare, section: 'Career & Support' },
  { label: 'Offers', path: '/candidate/offers', icon: Gift, section: 'Career & Support' },
  { label: 'Work Auth & Eligibility', path: '/candidate/eligibility', icon: Globe2, section: 'Compliance & Privacy' },
  { label: 'Privacy & Consent', path: '/candidate/privacy', icon: Shield, section: 'Compliance & Privacy' },
];

interface PublicJobItem {
  id: string;
  code: string;
  title: string;
  department: string;
  location: string;
  workMode: string;
  employmentType: string;
  experienceMinYears: number;
  requiredSkills: string[];
  description: string;
  deadline: string;
}

export const CandidatePortal: React.FC = () => {
  const { path, navigate } = useRouter();
  const { apiFetch, hasPortal, token, user } = useAuth();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [signOffer, setSignOffer] = useState<Offer | null>(null);
  const [signedByName, setSignedByName] = useState('');
  const [acceptChecked, setAcceptChecked] = useState(false);
  const [signing, setSigning] = useState(false);
  const [hasDrawnSig, setHasDrawnSig] = useState(false);
  const [declineOffer, setDeclineOffer] = useState<Offer | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [timelineAppId, setTimelineAppId] = useState<string | null>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  const downloadOfferPdf = async (offer: Offer) => {
    try {
      const res = await fetch(`/api/candidate/offers/${encodeURIComponent(offer.id)}/pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error('Unable to download offer letter PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nakshatara-offer-${offer.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Offer letter PDF downloaded', 'success');
    } catch (err) {
      notify('Download failed', 'error', (err as Error).message);
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const clearSignatureCanvas = () => {
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawnSig(false);
  };
  const [data, setData] = useState<{
    profile: CandidateSelfView;
    profileCompleteness: number;
    applications: CandidateApplicationView[];
    interviews: { id: string; jobTitle: string; round: string; scheduledDate: string; scheduledTime: string; mode: string; meetingLink: string; status: string }[];
    assessments: { id: string; title: string; jobTitle: string; type: string; dueDate: string; status: string; instructions: string; score?: number; scoreReleasedToCandidate: boolean }[];
    offers: Offer[];
    notifications: NotificationItem[];
    recommendedJobs: PublicJobItem[];
    openJobs: PublicJobItem[];
    resumes: { id: string; fileName: string; fileType: string; uploadedAt: string; parsingStatus: string; fileSizeBytes: number }[];
  } | null>(null);

  const [profileForm, setProfileForm] = useState({ headline: '', phone: '', location: '', skillsText: '', totalExperienceYears: 0, educationLevel: '' });
  const [resumeDraft, setResumeDraft] = useState({ fileName: 'my_resume_2026.pdf', fileType: 'pdf' as 'pdf' | 'docx' | 'txt', rawText: '' });
  const [practiceTab, setPracticeTab] = useState<'video' | 'agent' | 'proctored'>('video');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<NonNullable<typeof data>>('/api/candidate/dashboard');
      setData(res);
      setProfileForm({
        headline: res.profile.headline,
        phone: res.profile.phone,
        location: res.profile.location,
        skillsText: res.profile.skills.join(', '),
        totalExperienceYears: res.profile.totalExperienceYears,
        educationLevel: res.profile.educationLevel,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (hasPortal('candidate')) loadData();
  }, [hasPortal, loadData]);

  useEffect(() => {
    if (pipelineRevision > 0 && hasPortal('candidate')) {
      void loadData();
    }
  }, [pipelineRevision, hasPortal, loadData]);

  if (!hasPortal('candidate')) {
    return (
      <PermissionDeniedState
        message="This portal is restricted to authenticated Candidate accounts."
        action={
          <button
            type="button"
            onClick={() => navigate('/login/candidate')}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-[#2BB673] text-white"
          >
            Go to Candidate Sign In
          </button>
        }
      />
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/candidate/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          headline: profileForm.headline,
          phone: profileForm.phone,
          location: profileForm.location,
          totalExperienceYears: Number(profileForm.totalExperienceYears),
          educationLevel: profileForm.educationLevel,
          skills: profileForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      notify('Profile updated', 'success');
      loadData();
    } catch (err) {
      notify('Update failed', 'error', (err as Error).message);
    }
  };

  const handleApply = async (jobId: string) => {
    try {
      await apiFetch('/api/candidate/apply', { method: 'POST', body: JSON.stringify({ jobId }) });
      notify('Application submitted', 'success');
      loadData();
    } catch (err) {
      notify('Unable to apply', 'warning', (err as Error).message);
    }
  };

  const currentNav = CANDIDATE_NAV.find((n) => n.path === path) || CANDIDATE_NAV[0];

  return (
    <PortalShell
      portal="candidate"
      portalTitle="Candidate Portal"
      navItems={CANDIDATE_NAV}
      pageTitle={currentNav.label}
      pageSubtitle="Your private career workspace — visible solely to you"
      headerAction={
        <button type="button" onClick={loadData} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[#DCE7EE] text-[#526872] hover:text-[#063B47]">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : error || !data ? (
        <ErrorState message={error || 'Unable to load candidate portal.'} onRetry={loadData} />
      ) : (
        <>
          {path === '/candidate' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="glass-panel rounded-xl p-5">
                  <p className="text-xs text-[#526872]">Active Applications</p>
                  <p className="font-mono text-2xl font-semibold text-[#063B47] mt-2 tabular-nums">{data.applications.length}</p>
                </div>
                <div className="glass-panel rounded-xl p-5">
                  <p className="text-xs text-[#526872]">Upcoming Interviews</p>
                  <p className="font-mono text-2xl font-semibold text-[#0D6472] mt-2 tabular-nums">{data.interviews.length}</p>
                </div>
                <div className="glass-panel rounded-xl p-5">
                  <p className="text-xs text-[#526872]">Assessments</p>
                  <p className="font-mono text-2xl font-semibold text-[#A67806] mt-2 tabular-nums">{data.assessments.length}</p>
                </div>
                <div className="glass-panel rounded-xl p-5">
                  <p className="text-xs text-[#526872]">Profile Completeness</p>
                  <p className="font-mono text-2xl font-semibold text-[#1D8F59] mt-2 tabular-nums">{data.profileCompleteness}%</p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#072D3C] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#0D6472]/50">
                <div className="space-y-1">
                  <p className="text-xs uppercase tracking-wider font-semibold text-[#F5C018] inline-flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5" /> New · AI Agent-Driven
                  </p>
                  <h2 className="text-lg font-bold">Mock Interview Room with Live Speech &amp; Emotion Analysis</h2>
                  <p className="text-xs text-[#D5E6ED]">
                    Rehearse with real-time speech transcription, instant tone &amp; pacing coaching, and an automated recruiter feedback report.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/candidate/mock-interview')}
                  className="px-5 py-2.5 rounded-lg text-xs font-bold bg-[#39B54A] text-white hover:bg-[#2F9E3F] shrink-0"
                >
                  Enter Interview Room
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="glass-panel rounded-2xl p-6">
                  <h2 className="text-base font-semibold text-[#063B47] mb-4">Recommended Open Roles</h2>
                  <div className="space-y-3">
                    {data.recommendedJobs.map((j) => {
                      const already = data.applications.some((a) => a.jobId === j.id);
                      return (
                        <div key={j.id} className="flex items-center justify-between gap-3 py-2.5 border-b border-[#E7F0F5] last:border-b-0">
                          <div>
                            <p className="text-sm font-medium text-[#063B47]">{j.title}</p>
                            <p className="text-xs text-[#526872]">{j.department} · {j.location} · {j.workMode}</p>
                          </div>
                          {already ? (
                            <span className="text-xs text-[#1D8F59]">Applied</span>
                          ) : (
                            <button type="button" onClick={() => handleApply(j.id)} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#063B47] text-white shrink-0">
                              Apply
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="glass-panel rounded-2xl p-6">
                  <h2 className="text-base font-semibold text-[#063B47] mb-4">Recent Notifications</h2>
                  <div className="space-y-3">
                    {data.notifications.length === 0 ? (
                      <p className="text-xs text-[#526872]">No notifications yet.</p>
                    ) : (
                      data.notifications.map((n) => (
                        <div key={n.id} className="py-2.5 border-b border-[#E7F0F5] last:border-b-0">
                          <p className="text-sm font-medium text-[#063B47]">{n.title}</p>
                          <p className="text-xs text-[#526872] mt-0.5">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {path === '/candidate/profile' && (
            <div className="space-y-6">
              <form onSubmit={handleSaveProfile} className="glass-panel rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-semibold text-[#063B47]">Personal Profile</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input placeholder="Professional Headline" value={profileForm.headline} onChange={(e) => setProfileForm({ ...profileForm, headline: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input placeholder="Phone" value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input placeholder="Location" value={profileForm.location} onChange={(e) => setProfileForm({ ...profileForm, location: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input type="number" min={0} placeholder="Experience Years" value={profileForm.totalExperienceYears} onChange={(e) => setProfileForm({ ...profileForm, totalExperienceYears: Number(e.target.value) })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input placeholder="Highest Education" value={profileForm.educationLevel} onChange={(e) => setProfileForm({ ...profileForm, educationLevel: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                  <input placeholder="Skills (comma-separated)" value={profileForm.skillsText} onChange={(e) => setProfileForm({ ...profileForm, skillsText: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2 text-sm" />
                </div>
                <button type="submit" className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#2BB673] text-white">Save Profile</button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/api/candidate/resumes', { method: 'POST', body: JSON.stringify(resumeDraft) });
                    notify('Resume uploaded', 'success');
                    setResumeDraft({ ...resumeDraft, rawText: '' });
                    loadData();
                  } catch (err) {
                    notify('Upload failed', 'error', (err as Error).message);
                  }
                }}
                className="glass-panel rounded-2xl p-6 space-y-3"
              >
                <h2 className="text-base font-semibold text-[#063B47]">Upload Resume</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input required value={resumeDraft.fileName} onChange={(e) => setResumeDraft({ ...resumeDraft, fileName: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                  <select value={resumeDraft.fileType} onChange={(e) => setResumeDraft({ ...resumeDraft, fileType: e.target.value as 'pdf' | 'docx' | 'txt' })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm text-[#063B47]">
                    <option value="pdf">PDF</option>
                    <option value="docx">DOCX</option>
                    <option value="txt">TXT</option>
                  </select>
                </div>
                <textarea required minLength={10} rows={3} placeholder="Paste resume summary text for instant upload..." value={resumeDraft.rawText} onChange={(e) => setResumeDraft({ ...resumeDraft, rawText: e.target.value })} className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs font-mono" />
                <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Upload Resume</button>
                <div className="pt-3 border-t border-[#DCE7EE] space-y-2 text-xs">
                  {data.resumes.map((r) => (
                    <div key={r.id} className="flex justify-between">
                      <span className="font-mono text-[#063B47]">{r.fileName}</span>
                      <StatusLabel status={r.parsingStatus} tone="success" />
                    </div>
                  ))}
                </div>
              </form>
              <div className="lg:col-span-2">
                <CandidateResumeCoach
                  openJobs={data.openJobs}
                  savedSkills={data.profile.skills}
                  headline={data.profile.headline}
                />
              </div>
            </div>
          )}

          {path === '/candidate/jobs' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {data.openJobs.map((j) => {
                const already = data.applications.some((a) => a.jobId === j.id);
                return (
                  <div key={j.id} className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#0D6472]">{j.department} · {j.location} · {j.workMode}</p>
                      <h3 className="text-lg font-semibold text-[#063B47] mt-1">{j.title}</h3>
                      <p className="text-xs text-[#526872] mt-2 leading-relaxed">{j.description}</p>
                      <p className="text-xs text-[#526872] mt-3">Required skills: {j.requiredSkills.join(', ')}</p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-[#DCE7EE]">
                      <span className="text-xs font-mono text-[#526872]">{j.experienceMinYears}+ yrs · Due {j.deadline}</span>
                      {already ? (
                        <span className="text-xs font-medium text-[#1D8F59]">Already Applied</span>
                      ) : (
                        <button type="button" onClick={() => handleApply(j.id)} className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">
                          Apply Now
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {path === '/candidate/applications' && (
            <div className="space-y-4">
              {data.applications.map((app) => (
                <div key={app.id} className="glass-panel rounded-2xl p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-[#063B47]">{app.jobTitle}</h3>
                      <p className="text-xs text-[#526872]">{app.department} · Applied {new Date(app.appliedAt).toLocaleDateString()}</p>
                    </div>
                    <StatusLabel status={app.publicStatusLabel} tone={app.stage === 'rejected' ? 'error' : 'success'} />
                  </div>
                  <div className="mt-4 pt-3 border-t border-[#E7F0F5] flex flex-wrap items-center justify-between gap-3 text-xs text-[#526872]">
                    <div className="flex flex-wrap gap-4">
                      {app.stageTimeline.map((st, idx) => (
                        <span key={idx}>
                          <strong className="text-[#063B47]">{st.stage}</strong> · {new Date(st.date).toLocaleDateString()}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setTimelineAppId(app.id)}
                      className="px-3 py-1.5 rounded-lg border border-[#CFE3EA] bg-[#E7F3F8] hover:bg-[#D4EAF3] text-[#063B47] text-xs font-semibold"
                    >
                      View Full Timeline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {path === '/candidate/interviews' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#063B47] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-[11px] font-mono uppercase text-[#F0C43C] inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" /> Real-Time ID Proof &amp; Proctoring
                  </p>
                  <p className="text-sm font-bold">Ready to attend your verified AI-proctored interview?</p>
                  <p className="text-xs text-[#C7DFE7]">Complete ID proof + face match verification, active liveness check, and enter fullscreen locked mode.</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/candidate/proctored-interview')}
                  className="px-4 py-2.5 rounded-lg bg-[#2BB673] hover:bg-[#239C62] text-white text-xs font-bold shrink-0"
                >
                  Open Verified Interview Gate
                </button>
              </div>
              {data.interviews.length === 0 ? (
                <div className="glass-panel rounded-2xl p-8 text-center text-sm text-[#526872]">No interviews scheduled yet.</div>
              ) : (
                data.interviews.map((iv) => (
                  <div key={iv.id} className="glass-panel rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[#063B47]">{iv.jobTitle} — {iv.round}</h3>
                      <p className="text-xs text-[#526872] mt-1 font-mono">{iv.scheduledDate} · {iv.scheduledTime} · {iv.mode}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusLabel status={iv.status} tone="success" />
                      {iv.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => {
                            downloadInterviewIcs({
                              id: iv.id,
                              jobTitle: iv.jobTitle,
                              round: iv.round,
                              scheduledDate: iv.scheduledDate,
                              scheduledTime: iv.scheduledTime,
                              durationMinutes: 60,
                              mode: iv.mode,
                              meetingLink: iv.meetingLink,
                            });
                            notify('Calendar invite downloaded (.ics)', 'success');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE7EE] bg-white text-[#0D6472] text-xs font-semibold hover:border-[#0D6472]"
                        >
                          <Download className="w-3.5 h-3.5" /> Add to Calendar (.ics)
                        </button>
                      )}
                      {iv.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => navigate('/candidate/proctored-interview')}
                          className="px-3 py-1.5 rounded-lg bg-[#063B47] text-white text-xs font-semibold"
                        >
                          Verify ID &amp; Attend
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {path === '/candidate/proctored-interview' && (
            <ProctoredAiInterviewRoom openJobs={data.openJobs} />
          )}

          {path === '/candidate/mock-interview' && (
            <div className="space-y-5">
              <div className="inline-flex rounded-xl bg-white border border-[#DCE7EE] p-1">
                <button
                  type="button"
                  onClick={() => setPracticeTab('video')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    practiceTab === 'video' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  Video Practice Room
                </button>
                <button
                  type="button"
                  onClick={() => setPracticeTab('agent')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    practiceTab === 'agent' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  Live AI Mock Interview
                </button>
                <button
                  type="button"
                  onClick={() => setPracticeTab('proctored')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    practiceTab === 'proctored' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  Proctored AI &amp; ID Guard
                </button>
              </div>
              {practiceTab === 'video' ? (
                <VideoPracticeRoom openJobs={data.openJobs} />
              ) : practiceTab === 'proctored' ? (
                <ProctoredAiInterviewRoom openJobs={data.openJobs} />
              ) : (
                <MockInterviewRoom openJobs={data.openJobs} />
              )}
            </div>
          )}

          {path === '/candidate/roadmap' && (
            <SkillGapRoadmap
              candidateSkills={data.profile.skills}
              openJobs={data.openJobs}
              onStartMockInterview={() => navigate('/candidate/mock-interview')}
            />
          )}

          {path === '/candidate/assessments' && (
            <div className="space-y-4">
              {data.assessments.map((asm) => (
                <div key={asm.id} className="glass-panel rounded-2xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-[#063B47]">{asm.title}</h3>
                    <StatusLabel status={asm.status} tone={asm.status === 'submitted' ? 'success' : 'warning'} />
                  </div>
                  <p className="text-xs text-[#526872]">{asm.instructions}</p>
                  {asm.status !== 'submitted' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/candidate/assessments/${asm.id}/submit`, { method: 'POST', body: JSON.stringify({ submissionNote: 'Completed assessment in Candidate Portal.' }) });
                        notify('Assessment submitted', 'success');
                        loadData();
                      }}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2BB673] text-white"
                    >
                      Mark as Submitted
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {path === '/candidate/offers' && (
            <div className="space-y-4">
              {data.offers.length === 0 ? (
                <div className="glass-panel rounded-2xl p-8 text-center">
                  <p className="text-sm text-[#526872]">No released offers at this stage. Released offer letters appear strictly here.</p>
                </div>
              ) : (
                data.offers.map((o) => {
                  const bonusAmt = Math.round((o.annualCompensation * o.bonusPercent) / 100);
                  return (
                    <article key={o.id} className="glass-panel rounded-2xl p-6 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold text-[#063B47]">{o.jobTitle}</h3>
                            <StatusLabel
                              status={o.status}
                              tone={o.status === 'accepted' ? 'success' : o.status === 'declined' ? 'error' : 'info'}
                            />
                          </div>
                          <p className="text-xs text-[#526872] mt-1">
                            {o.department} · {o.location} · Joining {o.joiningDate}
                          </p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-[10px] font-mono text-[#526872]">ANNUAL FIXED CTC</p>
                          <p className="font-mono text-2xl font-bold text-[#1D8F59]">
                            ₹{o.annualCompensation.toLocaleString('en-IN')}
                          </p>
                          <p className="text-[11px] text-[#526872]">
                            + {o.bonusPercent}% bonus (₹{bonusAmt.toLocaleString('en-IN')})
                            {o.equityGrant ? ` · ${o.equityGrant}` : ''}
                          </p>
                        </div>
                      </div>

                      {o.status === 'accepted' && o.signedByName && (
                        <>
                          <div className="rounded-xl bg-[#E8F8F0] border border-[#BCEAD2] px-4 py-3 text-xs text-[#146B41] flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold">
                              <CheckCircle2 className="w-4 h-4" />
                              E-signed by {o.signedByName} on {o.signedAt ? new Date(o.signedAt).toLocaleString() : 'record'}
                            </span>
                            {o.signatureHash && (
                              <span className="font-mono text-[10px] bg-white/80 px-2 py-0.5 rounded border border-[#BCEAD2]">
                                SHA-256: {o.signatureHash.slice(0, 16)}…
                              </span>
                            )}
                          </div>
                          {o.onboardingChecklist && o.onboardingChecklist.length > 0 && (
                            <div className="rounded-xl border border-[#DCE7EE] dark:border-[#244454] bg-[#F8FBFD] dark:bg-[#122630] p-4 space-y-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <h4 className="font-bold text-[#063B47] dark:text-[#E6F0F4]">Post-Hire Onboarding Checklist</h4>
                                <span className="font-mono text-[11px] font-bold text-[#0D6472] dark:text-[#66C7DC]">
                                  {o.onboardingChecklist.filter((t) => t.completed).length}/{o.onboardingChecklist.length} complete
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {o.onboardingChecklist.map((task) => {
                                  const isCandidateOwned = !task.owner || task.owner === 'candidate';
                                  return (
                                    <button
                                      key={task.id}
                                      type="button"
                                      disabled={!isCandidateOwned}
                                      onClick={async () => {
                                        if (!isCandidateOwned) return;
                                        try {
                                          await apiFetch(`/api/candidate/offers/${encodeURIComponent(o.id)}/onboarding`, {
                                            method: 'PATCH',
                                            body: JSON.stringify({ taskId: task.id, completed: !task.completed }),
                                          });
                                          notify('Onboarding task updated', 'success');
                                          loadData();
                                        } catch (err) {
                                          notify('Could not update task', 'error', (err as Error).message);
                                        }
                                      }}
                                      className={`flex items-start gap-2 text-left px-3 py-2 rounded-lg border transition-colors ${
                                        task.completed
                                          ? 'border-[#BCEAD2] bg-[#F2FBF6] dark:bg-[#0E291F] dark:border-[#1E6145]'
                                          : isCandidateOwned
                                          ? 'border-[#DCE7EE] bg-white hover:border-[#0D6472] dark:bg-[#0E1F27] dark:border-[#244454]'
                                          : 'border-[#E7F0F5] bg-[#F3F8FB]/60 opacity-75 cursor-default dark:bg-[#0E1F27]/60'
                                      }`}
                                    >
                                      <CheckCircle2
                                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                                          task.completed ? 'text-[#1D8F59] dark:text-[#6EE0A7]' : 'text-[#9BB0BA]'
                                        }`}
                                      />
                                      <span className={task.completed ? 'line-through text-[#526872]' : 'text-[#063B47] dark:text-[#E6F0F4]'}>
                                        {task.item}
                                        {!isCandidateOwned && (
                                          <span className="ml-1.5 text-[10px] font-bold uppercase text-[#526872]">
                                            ({task.owner})
                                          </span>
                                        )}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {o.status === 'declined' && (
                        <div className="rounded-xl bg-[#FDECEA] border border-[#F6C8C3] px-4 py-3 text-xs text-[#C93628]">
                          Offer declined{o.declinedReason ? `: ${o.declinedReason}` : '.'}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7F0F5]">
                        <button
                          type="button"
                          onClick={() => void downloadOfferPdf(o)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCE7EE] bg-white text-xs font-semibold text-[#063B47] hover:border-[#0D6472]"
                        >
                          <Download className="w-3.5 h-3.5 text-[#0D6472]" /> Download PDF Offer
                        </button>
                        {o.status === 'released' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSignOffer(o);
                                setSignedByName(data.profile.name || user?.name || '');
                                setAcceptChecked(false);
                                setHasDrawnSig(false);
                              }}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2BB673] hover:bg-[#239C62] text-white text-xs font-bold"
                            >
                              <FileSignature className="w-3.5 h-3.5" /> Accept &amp; E-Sign
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeclineOffer(o);
                                setDeclineReason('');
                              }}
                              className="px-3.5 py-2 rounded-lg border border-[#E02D30]/40 text-[#C62427] text-xs font-semibold hover:bg-[#E02D30]/10"
                            >
                              Decline Offer
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })
              )}

              {/* E-Signature Modal */}
              {signOffer && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#063B47]/60 backdrop-blur-xs p-4">
                  <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-[#DCE7EE] overflow-hidden">
                    <header className="bg-[#063B47] text-white px-5 py-4 flex items-center justify-between">
                      <div>
                        <h3 className="text-base font-bold">Accept &amp; Electronically Sign Offer</h3>
                        <p className="text-[11px] text-[#B8DCE4]">{signOffer.jobTitle} · ₹{signOffer.annualCompensation.toLocaleString('en-IN')}/yr</p>
                      </div>
                      <button type="button" onClick={() => setSignOffer(null)} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20">
                        <X className="w-4 h-4" />
                      </button>
                    </header>
                    <div className="p-5 space-y-4 text-xs">
                      <label className="block space-y-1">
                        <span className="font-semibold text-[#063B47]">Full Legal Name</span>
                        <input
                          value={signedByName}
                          onChange={(e) => setSignedByName(e.target.value)}
                          placeholder="Type your full legal name"
                          className="w-full rounded-xl border border-[#DCE7EE] px-3 py-2 text-sm text-[#063B47]"
                        />
                      </label>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#063B47]">Draw Signature (optional)</span>
                          <button type="button" onClick={clearSignatureCanvas} className="text-[11px] text-[#0D6472] hover:underline font-semibold">
                            Clear
                          </button>
                        </div>
                        <canvas
                          ref={sigCanvasRef}
                          width={460}
                          height={120}
                          onPointerDown={(e) => {
                            const ctx = sigCanvasRef.current?.getContext('2d');
                            if (!ctx) return;
                            const pt = getCanvasPoint(e);
                            isDrawingRef.current = true;
                            ctx.strokeStyle = '#063B47';
                            ctx.lineWidth = 2.4;
                            ctx.lineCap = 'round';
                            ctx.beginPath();
                            ctx.moveTo(pt.x, pt.y);
                          }}
                          onPointerMove={(e) => {
                            if (!isDrawingRef.current) return;
                            const ctx = sigCanvasRef.current?.getContext('2d');
                            if (!ctx) return;
                            const pt = getCanvasPoint(e);
                            ctx.lineTo(pt.x, pt.y);
                            ctx.stroke();
                            setHasDrawnSig(true);
                          }}
                          onPointerUp={() => { isDrawingRef.current = false; }}
                          onPointerLeave={() => { isDrawingRef.current = false; }}
                          className="w-full h-[120px] rounded-xl border-2 border-dashed border-[#DCE7EE] bg-[#F8FBFD] touch-none cursor-crosshair"
                        />
                      </div>
                      <label className="flex items-start gap-2.5 cursor-pointer text-[#526872]">
                        <input
                          type="checkbox"
                          checked={acceptChecked}
                          onChange={(e) => setAcceptChecked(e.target.checked)}
                          className="mt-0.5 accent-[#2BB673]"
                        />
                        <span>I confirm that I accept the terms of this employment offer and agree that my typed name and optional drawn signature constitute my electronic signature.</span>
                      </label>
                      <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={() => setSignOffer(null)} className="px-4 py-2 rounded-lg border border-[#DCE7EE] text-[#526872] font-semibold">
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={signing || signedByName.trim().length < 2 || !acceptChecked}
                          onClick={async () => {
                            setSigning(true);
                            try {
                              const sigUrl = hasDrawnSig && sigCanvasRef.current
                                ? sigCanvasRef.current.toDataURL('image/png')
                                : undefined;
                              await apiFetch(`/api/candidate/offers/${encodeURIComponent(signOffer.id)}/sign`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  signedByName: signedByName.trim(),
                                  accepted: true,
                                  signatureDataUrl: sigUrl,
                                }),
                              });
                              notify('Offer accepted & e-signed!', 'success', 'Your signed PDF certificate is now ready to download.');
                              setSignOffer(null);
                              loadData();
                            } catch (err) {
                              notify('Could not sign offer', 'error', (err as Error).message);
                            } finally {
                              setSigning(false);
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-[#2BB673] hover:bg-[#239C62] text-white font-bold disabled:opacity-50"
                        >
                          {signing ? 'Signing…' : 'Confirm & E-Sign'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Decline Offer Modal */}
              {declineOffer && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#063B47]/60 backdrop-blur-xs p-4">
                  <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-[#DCE7EE] p-5 space-y-4 text-xs">
                    <h3 className="text-base font-bold text-[#063B47]">Decline Offer</h3>
                    <p className="text-[#526872]">Are you sure you want to decline the offer for <strong>{declineOffer.jobTitle}</strong>? You may share an optional reason with the recruiting team.</p>
                    <textarea
                      rows={3}
                      value={declineReason}
                      onChange={(e) => setDeclineReason(e.target.value)}
                      placeholder="Optional note (e.g., accepted another opportunity, timing)..."
                      className="w-full rounded-xl border border-[#DCE7EE] px-3 py-2"
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setDeclineOffer(null)} className="px-3.5 py-2 rounded-lg border border-[#DCE7EE] text-[#526872] font-semibold">
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/candidate/offers/${encodeURIComponent(declineOffer.id)}/decline`, {
                              method: 'POST',
                              body: JSON.stringify({ reason: declineReason.trim() || undefined }),
                            });
                            notify('Offer declined', 'warning');
                            setDeclineOffer(null);
                            loadData();
                          } catch (err) {
                            notify('Action failed', 'error', (err as Error).message);
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-[#C93628] text-white font-bold"
                      >
                        Confirm Decline
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {path === '/candidate/messages' && <LiveMessagingHub portal="candidate" />}

          {path === '/candidate/assistant' && (
            <CandidateAssistantBot
              mode="full"
              applications={data.applications}
              interviews={data.interviews}
              assessments={data.assessments}
              onNavigate={navigate}
            />
          )}

          {path === '/candidate/privacy' && (
            <div className="glass-panel rounded-2xl p-6 max-w-2xl space-y-5">
              <h2 className="text-base font-semibold text-[#063B47]">Privacy, Consent &amp; Security Controls</h2>
              {[
                { key: 'dataProcessing', label: 'Permit application data processing for active roles', val: data.profile.consent.dataProcessing },
                { key: 'aiAssistedReview', label: 'Permit assistive resume extraction & rule-based matching', val: data.profile.consent.aiAssistedReview },
                { key: 'talentPoolRetention', label: 'Retain profile for future matched openings', val: data.profile.consent.talentPoolRetention },
              ].map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3 border-b border-[#E7F0F5]">
                  <span className="text-sm text-[#063B47]">{item.label}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('/api/candidate/profile', {
                        method: 'PATCH',
                        body: JSON.stringify({
                          consent: { ...data.profile.consent, [item.key]: !item.val },
                        }),
                      });
                      notify('Consent preference saved', 'success');
                      loadData();
                    }}
                    className={`px-3 py-1 rounded text-xs font-medium ${item.val ? 'bg-[#2BB673]/15 text-[#1D8F59]' : 'bg-[#E7F3F8] text-[#526872]'}`}
                  >
                    {item.val ? 'Granted' : 'Withdrawn'}
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between gap-4 pt-2">
                <span className="text-sm text-[#063B47]">Two-Factor Authentication (OTP)</span>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await apiFetch<{ twoFactorEnabled: boolean }>('/api/auth/toggle-2fa', { method: 'POST' });
                    notify(`2FA ${res.twoFactorEnabled ? 'enabled' : 'disabled'}`, 'success');
                    loadData();
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#0D6472]/40 text-[#0D6472]"
                >
                  {user?.twoFactorEnabled ? 'Disable 2FA' : 'Toggle 2FA'}
                </button>
              </div>
            </div>
          )}
          {path === '/candidate/eligibility' && <CandidateEligibilitySelfService />}
          {path === '/candidate/recorded-interview' && <RecordedAiInterviewRoom openJobs={data.openJobs} />}
          {path !== '/candidate/assistant' && (
            <CandidateAssistantBot
              mode="floating"
              applications={data.applications}
              interviews={data.interviews}
              assessments={data.assessments}
              onNavigate={navigate}
            />
          )}
        </>
      )}
      <ApplicationTimelineModal
        applicationId={timelineAppId}
        onClose={() => setTimelineAppId(null)}
      />
    </PortalShell>
  );
};
