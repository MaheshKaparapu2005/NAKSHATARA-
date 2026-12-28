import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Calendar,
  ClipboardList,
  Compass,
  FileText,
  Gift,
  LayoutDashboard,
  MessageSquare,
  Mic,
  RefreshCw,
  Shield,
  User,
} from 'lucide-react';
import { PortalShell, type NavItem } from '../components/PortalShell';
import { ErrorState, LoadingSkeleton, PermissionDeniedState, StatusLabel } from '../components/StateViews';
import { MockInterviewRoom } from '../components/MockInterviewRoom';
import { VideoPracticeRoom } from '../components/VideoPracticeRoom';
import { SkillGapRoadmap } from '../components/SkillGapRoadmap';
import { LiveMessagingHub } from '../components/LiveMessagingHub';
import { CandidateAssistantBot } from '../components/CandidateAssistantBot';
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
  { label: 'Dashboard', path: '/candidate', icon: LayoutDashboard },
  { label: 'Profile & Resume', path: '/candidate/profile', icon: User },
  { label: 'Discover Jobs', path: '/candidate/jobs', icon: Briefcase },
  { label: 'My Applications', path: '/candidate/applications', icon: FileText },
  { label: 'Interviews', path: '/candidate/interviews', icon: Calendar },
  { label: 'AI Mock Interview', path: '/candidate/mock-interview', icon: Mic },
  { label: 'Skill-Gap Roadmap', path: '/candidate/roadmap', icon: Compass },
  { label: 'Assessments', path: '/candidate/assessments', icon: ClipboardList },
  { label: 'Offers', path: '/candidate/offers', icon: Gift },
  { label: 'Live Messages', path: '/candidate/messages', icon: MessageSquare },
  { label: 'AI Career Assistant', path: '/candidate/assistant', icon: MessageSquare },
  { label: 'Privacy & Consent', path: '/candidate/privacy', icon: Shield },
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
  const { apiFetch, hasPortal, user } = useAuth();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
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
  const [practiceTab, setPracticeTab] = useState<'video' | 'agent'>('video');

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
                  <div className="mt-4 pt-3 border-t border-[#E7F0F5] flex flex-wrap gap-4 text-xs text-[#526872]">
                    {app.stageTimeline.map((st, idx) => (
                      <span key={idx}>
                        <strong className="text-[#063B47]">{st.stage}</strong> · {new Date(st.date).toLocaleDateString()}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {path === '/candidate/interviews' && (
            <div className="space-y-4">
              {data.interviews.length === 0 ? (
                <div className="glass-panel rounded-2xl p-8 text-center text-sm text-[#526872]">No interviews scheduled yet.</div>
              ) : (
                data.interviews.map((iv) => (
                  <div key={iv.id} className="glass-panel rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[#063B47]">{iv.jobTitle} — {iv.round}</h3>
                      <p className="text-xs text-[#526872] mt-1 font-mono">{iv.scheduledDate} · {iv.scheduledTime} · {iv.mode}</p>
                    </div>
                    <StatusLabel status={iv.status} tone="success" />
                  </div>
                ))
              )}
            </div>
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
              </div>
              {practiceTab === 'video' ? (
                <VideoPracticeRoom openJobs={data.openJobs} />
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
            <div className="glass-panel rounded-2xl p-8 text-center">
              {data.offers.length === 0 ? (
                <p className="text-sm text-[#526872]">No released offers at this stage. Released offer letters appear strictly here.</p>
              ) : (
                data.offers.map((o) => (
                  <div key={o.id} className="text-left space-y-1">
                    <p className="font-semibold text-[#063B47]">{o.jobTitle}</p>
                    <p className="font-mono text-sm text-[#1D8F59]">₹{o.annualCompensation.toLocaleString('en-IN')} / yr</p>
                  </div>
                ))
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
    </PortalShell>
  );
};
