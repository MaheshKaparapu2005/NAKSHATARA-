import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cloud,
  Cpu,
  Download,
  FileSearch,
  FileSpreadsheet,
  GitBranch,
  Layers,
  LayoutDashboard,
  Link2,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Globe2,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { PortalShell, type NavItem } from '../components/PortalShell';
import { DataTable } from '../components/DataTable';
import { ErrorState, LoadingSkeleton, PermissionDeniedState, StatusLabel } from '../components/StateViews';
import { ScreeningWorkstation } from '../components/ScreeningWorkstation';
import { HrAnalyticsDashboard } from '../components/HrAnalyticsDashboard';
import { InterviewScheduler } from '../components/InterviewScheduler';
import { HrMockReportsPanel } from '../components/HrMockReportsPanel';
import { HrProctorMonitor } from '../components/HrProctorMonitor';
import { FairnessAuditLab } from '../components/FairnessAuditLab';
import { WorkflowBuilder } from '../components/WorkflowBuilder';
import { LiveInterviewCopilot } from '../components/LiveInterviewCopilot';
import { LiveMessagingHub } from '../components/LiveMessagingHub';
import { OutreachCampaigns } from '../components/OutreachCampaigns';
import { OfferStudio } from '../components/OfferStudio';
import { ClientRequirementsModule } from '../components/ClientRequirementsModule';
import { BenchManagementModule } from '../components/BenchManagementModule';
import { CandidateAcquisitionModule } from '../components/CandidateAcquisitionModule';
import { GlobalEligibilityModule } from '../components/GlobalEligibilityModule';
import { VendorManagementModule } from '../components/VendorManagementModule';
import { WorkforceIntelligenceModule } from '../components/WorkforceIntelligenceModule';
import { AgentOrchestrationCenter } from '../components/AgentOrchestrationCenter';
import { HrInterviewIntelligenceCenter } from '../components/HrInterviewIntelligenceCenter';
import { MultiInterviewerScorecardModule } from '../components/MultiInterviewerScorecardModule';
import { StageSlaBanner } from '../components/StageSlaBanner';
import { BulkCsvImportModal } from '../components/BulkCsvImportModal';
import { syncCoreWorkspaceToCloud } from '../firebaseSync';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useToast } from '../components/ToastProvider';
import type {
  Agent,
  AgentExecutionLog,
  Application,
  ApplicationStage,
  Approval,
  Assessment,
  Candidate,
  Interview,
  Job,
  Offer,
  PublicUser,
  Resume,
  Workflow,
} from '../../shared/types.ts';

const HR_NAV: NavItem[] = [
  { label: 'Command Center', path: '/hr', icon: LayoutDashboard, section: 'Workspace' },
  { label: 'Jobs & JD Agent', path: '/hr/jobs', icon: Briefcase, section: 'Workspace' },
  { label: 'Candidates & Parsing', path: '/hr/candidates', icon: Users, section: 'Workspace' },
  { label: 'Matching & Screening', path: '/hr/matching', icon: Scale, section: 'Workspace' },
  { label: 'Pipeline (Kanban)', path: '/hr/pipeline', icon: GitBranch, section: 'Workspace' },
  { label: 'Interviews', path: '/hr/interviews', icon: Calendar, section: 'Interviews & AI' },
  { label: 'Panel Scorecards', path: '/hr/scorecards', icon: Scale, section: 'Interviews & AI' },
  { label: 'AI Interview Intelligence', path: '/hr/interview-intelligence', icon: Video, section: 'Interviews & AI' },
  { label: 'Assessments', path: '/hr/assessments', icon: ClipboardCheck, section: 'Interviews & AI' },
  {
    label: 'AI Recruitment',
    path: '/hr/ai-recruitment',
    icon: Sparkles,
    section: 'Interviews & AI',
    children: [
      { label: 'AI Requirement Matching', path: '/hr/ai-recruitment/matching', icon: Scale },
      { label: 'Candidate Comparison', path: '/hr/ai-recruitment/compare', icon: GitBranch },
      { label: 'Source Analytics', path: '/hr/ai-recruitment/analytics', icon: BarChart3 },
    ],
  },
  { label: 'AI Agent Center', path: '/hr/agents', icon: Bot, section: 'Interviews & AI' },
  { label: 'AI Orchestrator (16)', path: '/hr/orchestrator', icon: WorkflowIcon, section: 'Interviews & AI' },
  {
    label: 'Client Requirements',
    path: '/hr/clients',
    icon: Building2,
    section: 'Staffing & Clients',
    children: [
      { label: 'Overview', path: '/hr/clients', icon: LayoutDashboard },
      { label: 'Client Accounts', path: '/hr/clients/accounts', icon: Building2 },
      { label: 'Requirements & Match', path: '/hr/clients/requirements', icon: Layers },
      { label: 'Allocation Requests', path: '/hr/clients/allocations', icon: UserCheck },
    ],
  },
  {
    label: 'Bench Management',
    path: '/hr/bench',
    icon: Users,
    section: 'Staffing & Clients',
    children: [
      { label: 'Overview', path: '/hr/bench', icon: LayoutDashboard },
      { label: 'Bench Employees', path: '/hr/bench/employees', icon: Users },
      { label: 'Skill Inventory', path: '/hr/bench/skills', icon: Cpu },
      { label: 'Utilization & Aging', path: '/hr/bench/utilization', icon: BarChart3 },
    ],
  },
  {
    label: 'Candidate Management',
    path: '/hr/acquisition',
    icon: UserPlus,
    section: 'Staffing & Clients',
    children: [
      { label: 'Candidate Overview', path: '/hr/acquisition', icon: LayoutDashboard },
      { label: 'All Candidates', path: '/hr/acquisition/candidates', icon: Users },
      { label: 'Candidate Sources', path: '/hr/acquisition/sources', icon: Link2 },
      { label: 'LinkedIn Applications', path: '/hr/acquisition/linkedin', icon: Users },
      { label: 'Indeed Applications', path: '/hr/acquisition/indeed', icon: Users },
      { label: 'Naukri Applications', path: '/hr/acquisition/naukri', icon: Users },
      { label: 'Direct Applications', path: '/hr/acquisition/direct', icon: Users },
      { label: 'Employee Referrals', path: '/hr/acquisition/referrals', icon: UserPlus },
      { label: 'Bulk Candidate Import', path: '/hr/acquisition/bulk-import', icon: FileSpreadsheet },
    ],
  },
  {
    label: 'Client Placement',
    path: '/hr/placement',
    icon: Send,
    section: 'Staffing & Clients',
    children: [
      { label: 'Client Submissions', path: '/hr/placement/submissions', icon: Send },
      { label: 'Client Interviews', path: '/hr/placement/interviews', icon: Calendar },
      { label: 'Offer & Onboarding', path: '/hr/placement/onboarding', icon: ClipboardCheck },
      { label: 'Employee Conversions', path: '/hr/placement/conversions', icon: UserCheck },
    ],
  },
  { label: 'Vendor Management', path: '/hr/vendors', icon: Building2, section: 'Staffing & Clients' },
  { label: 'Offers & Approvals', path: '/hr/offers', icon: ShieldCheck, section: 'Communications & Ops' },
  { label: 'Live Messages', path: '/hr/messages', icon: MessageSquare, section: 'Communications & Ops' },
  { label: 'Communications', path: '/hr/communications', icon: Mail, section: 'Communications & Ops' },
  { label: 'Workflows', path: '/hr/workflows', icon: WorkflowIcon, section: 'Communications & Ops' },
  { label: 'HR Team', path: '/hr/team', icon: FileSearch, section: 'Communications & Ops' },
  {
    label: 'Global Eligibility',
    path: '/hr/eligibility',
    icon: Globe2,
    section: 'Governance & Insights',
    children: [
      { label: 'Visa & Work Auth', path: '/hr/eligibility', icon: ShieldCheck },
      { label: 'DOB & Client Policies', path: '/hr/eligibility/policies', icon: Scale },
      { label: 'AI Doc Extractor', path: '/hr/eligibility/extractor', icon: Sparkles },
      { label: 'Access Audit Logs', path: '/hr/eligibility/audit', icon: FileSearch },
    ],
  },
  { label: 'Fairness & Bias Lab', path: '/hr/fairness', icon: ShieldCheck, section: 'Governance & Insights' },
  { label: 'Analytics & Reports', path: '/hr/analytics', icon: BarChart3, section: 'Governance & Insights' },
  { label: 'Workforce Intelligence', path: '/hr/workforce', icon: TrendingUp, section: 'Governance & Insights' },
];

const CHART_COLORS = ['#063B47', '#2BB673', '#2896E6', '#F0C43C', '#0D6472'];
const PIPELINE_STAGES: ApplicationStage[] = ['new', 'eligibility_review', 'screened', 'shortlisted', 'interview', 'assessment', 'offer', 'hired', 'rejected'];

export const HrPortal: React.FC = () => {
  const { path, navigate } = useRouter();
  const { apiFetch, hasPortal, token } = useAuth();
  const { pipelineRevision } = useRealtime();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dash, setDash] = useState<{
    kpis: Record<string, number>;
    funnel: { stage: string; count: number }[];
    sourceBreakdown: { name: string; value: number }[];
    hiringTrend: { month: string; applicants: number; screened: number; hired: number }[];
    recommendations: Application[];
    upcomingInterviews: Interview[];
    agents: Agent[];
    activeAutomations: number;
    totalAutomations: number;
  } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentLogs, setAgentLogs] = useState<AgentExecutionLog[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [emailLogs, setEmailLogs] = useState<{ id: string; to: string; subject: string; template: string; status: string; timestamp: string }[]>([]);
  const [team, setTeam] = useState<PublicUser[]>([]);

  // Local UI state
  const [globalSearch, setGlobalSearch] = useState('');
  const [interviewTab, setInterviewTab] = useState<'schedule' | 'copilot' | 'mock_reports' | 'proctoring'>('schedule');
  const [commTab, setCommTab] = useState<'campaigns' | 'single'>('campaigns');
  const [searchFocused, setSearchFocused] = useState(false);
  const [dashRange, setDashRange] = useState<'3m' | '6m' | 'all'>('6m');
  const [checklistDismissed, setChecklistDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('nakshatara_hr_checklist_dismissed') === '1';
  });
  const [bulkCsvOpen, setBulkCsvOpen] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [pipelineView, setPipelineView] = useState<'kanban' | 'table'>('kanban');
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [selectedResumeId, setSelectedResumeId] = useState<string>('');
  const [transitionReason, setTransitionReason] = useState('');
  const [jdModalOpen, setJdModalOpen] = useState(false);
  const [jdGenerating, setJdGenerating] = useState(false);
  const [jdForm, setJdForm] = useState({
    title: '',
    department: 'Platform Engineering',
    location: 'Bengaluru',
    employmentType: 'Full-time' as 'Full-time' | 'Contract' | 'Internship',
    salaryMin: 1800000,
    salaryMax: 2800000,
    experienceMinYears: 3,
    experienceMaxYears: 6,
    educationLevel: 'Bachelor in Computer Science',
    skillsText: 'Python, FastAPI, PostgreSQL',
    description: '',
    openings: 2,
    deadline: '2027-02-28',
    evaluationCriteria: [] as string[],
    screeningQuestions: [] as string[],
    interviewQuestions: [] as string[],
    missingInfoFlags: [] as string[],
    publishNow: true,
  });

  const [sourceForm, setSourceForm] = useState({
    name: '',
    email: '',
    location: 'Bengaluru',
    source: 'Referral' as Candidate['source'],
    totalExperienceYears: 3,
    educationLevel: 'B.Tech CS',
    skillsText: 'Python, SQL',
    jobId: 'job_python_01',
    consentConfirmed: true,
  });
  const [parseForm, setParseForm] = useState({ candidateId: 'cand_karan_03', fileName: 'sample_resume.txt', fileType: 'txt' as 'pdf' | 'docx' | 'txt', rawText: '', useAi: false });
  const [interviewForm, setInterviewForm] = useState({ applicationId: 'app_03', round: 'Technical Screen' as Interview['round'], scheduledDate: '2026-12-28', scheduledTime: '11:00 AM IST', mode: 'Video' as Interview['mode'], interviewers: 'Siddharth Rao' });
  const [commForm, setCommForm] = useState({ to: 'candidate@nakshatara.ai', subject: '', template: 'interview_reminder' });
  const [wfForm, setWfForm] = useState({ name: '', description: '', trigger: 'Application Stage Changed', condition: 'Stage = shortlisted', action: 'Notify hiring manager' });
  const [explaining, setExplaining] = useState(false);
  const [recomputing, setRecomputing] = useState(false);
  const [parsingResume, setParsingResume] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [d, j, c, a, iv, asm, off, ag, wf, cm, tm] = await Promise.all([
        apiFetch<typeof dash>('/api/hr/dashboard'),
        apiFetch<{ jobs: Job[] }>('/api/hr/jobs'),
        apiFetch<{ candidates: Candidate[]; resumes: Resume[] }>('/api/hr/candidates'),
        apiFetch<{ applications: Application[] }>('/api/hr/applications'),
        apiFetch<{ interviews: Interview[] }>('/api/hr/interviews'),
        apiFetch<{ assessments: Assessment[] }>('/api/hr/assessments'),
        apiFetch<{ offers: Offer[]; approvals: Approval[] }>('/api/hr/offers'),
        apiFetch<{ agents: Agent[]; logs: AgentExecutionLog[] }>('/api/hr/agents'),
        apiFetch<{ workflows: Workflow[] }>('/api/hr/workflows'),
        apiFetch<{ emailLogs: typeof emailLogs }>('/api/hr/communications'),
        apiFetch<{ team: PublicUser[] }>('/api/hr/team'),
      ]);
      setDash(d);
      setJobs(j.jobs);
      setCandidates(c.candidates);
      setResumes(c.resumes);
      setApplications(a.applications);
      setInterviews(iv.interviews);
      setAssessments(asm.assessments);
      setOffers(off.offers);
      setApprovals(off.approvals);
      setAgents(ag.agents);
      setAgentLogs(ag.logs);
      setWorkflows(wf.workflows);
      setEmailLogs(cm.emailLogs);
      setTeam(tm.team);
      if (!selectedAppId && a.applications[0]) setSelectedAppId(a.applications[0].id);
      if (!selectedResumeId && c.resumes[0]) setSelectedResumeId(c.resumes[0].id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selectedAppId, selectedResumeId]);

  useEffect(() => {
    if (hasPortal('hr')) loadAll();
  }, [hasPortal, loadAll]);

  useEffect(() => {
    if (pipelineRevision > 0 && hasPortal('hr')) {
      void loadAll();
    }
  }, [pipelineRevision, hasPortal, loadAll]);

  const handleGenerateJd = async () => {
    if (!jdForm.title.trim()) {
      notify('Enter a role title first', 'warning');
      return;
    }
    setJdGenerating(true);
    try {
      const res = await apiFetch<{ draft: { description: string; suggestedSkills: string[]; missingInfoFlags: string[]; evaluationCriteria: string[]; screeningQuestions: string[]; interviewQuestions: string[] } }>('/api/hr/jobs/generate-jd', {
        method: 'POST',
        body: JSON.stringify({
          title: jdForm.title,
          department: jdForm.department,
          location: jdForm.location,
          employmentType: jdForm.employmentType,
          experienceMinYears: jdForm.experienceMinYears,
          experienceMaxYears: jdForm.experienceMaxYears,
          educationLevel: jdForm.educationLevel,
          skills: jdForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      setJdForm((prev) => ({
        ...prev,
        description: res.draft.description,
        skillsText: Array.from(new Set([...prev.skillsText.split(',').map((s) => s.trim()).filter(Boolean), ...res.draft.suggestedSkills])).join(', '),
        missingInfoFlags: res.draft.missingInfoFlags,
        evaluationCriteria: res.draft.evaluationCriteria,
        screeningQuestions: res.draft.screeningQuestions,
        interviewQuestions: res.draft.interviewQuestions,
      }));
      notify('AI job description draft generated', 'success', 'Review carefully before saving or publishing.');
    } catch (err) {
      notify('AI generation unavailable', 'error', (err as Error).message);
    } finally {
      setJdGenerating(false);
    }
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/hr/jobs', {
        method: 'POST',
        body: JSON.stringify({
          ...jdForm,
          requiredSkills: jdForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
          preferredSkills: [],
        }),
      });
      notify('Job requisition saved', 'success');
      setJdModalOpen(false);
      loadAll();
    } catch (err) {
      notify('Unable to create job', 'error', (err as Error).message);
    }
  };

  const handleStageChange = async (appId: string, stage: ApplicationStage, customReason?: string) => {
    const reason = (customReason || transitionReason).trim() || `HR updated stage to ${stage.replace('_', ' ')}`;
    try {
      await apiFetch(`/api/hr/applications/${appId}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({ stage, reason }),
      });
      setTransitionReason('');
      notify('Pipeline stage updated', 'success', reason);
      loadAll();
    } catch (err) {
      notify('Transition blocked', 'error', (err as Error).message);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/hr/reports/export', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Permission denied or export failed.');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nakshatara-pipeline-report.csv';
      a.click();
      URL.revokeObjectURL(url);
      notify('CSV exported', 'success');
    } catch (err) {
      notify('Export failed', 'error', (err as Error).message);
    }
  };

  const handleExplainMatch = async (appId: string) => {
    setExplaining(true);
    try {
      await apiFetch(`/api/hr/matching/${appId}/explain`, { method: 'POST' });
      notify('Evidence summary generated', 'success', 'Numeric deterministic score remains locked.');
      loadAll();
    } catch (err) {
      notify('AI summary error', 'error', (err as Error).message);
    } finally {
      setExplaining(false);
    }
  };

  const handleBatchStageChange = async (
    applicationIds: string[],
    stage: 'eligibility_review' | 'screened' | 'shortlisted' | 'interview' | 'rejected',
    reason: string
  ) => {
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/hr/applications/batch-stage', {
        method: 'POST',
        body: JSON.stringify({ applicationIds, stage, reason }),
      });
      notify(
        `Batch updated ${res.updatedCount} application${res.updatedCount === 1 ? '' : 's'}`,
        'success',
        `Moved to ${stage.replace('_', ' ')} with audit log entries.`
      );
      loadAll();
    } catch (err) {
      notify('Batch action failed', 'error', (err as Error).message);
    }
  };

  const handleRecomputeMatch = async (appId: string) => {
    setRecomputing(true);
    try {
      await apiFetch(`/api/hr/applications/${appId}/recompute-match`, { method: 'POST' });
      notify('Deterministic match recomputed', 'success', 'Protected fields remained excluded.');
      loadAll();
    } catch (err) {
      notify('Recompute failed', 'error', (err as Error).message);
    } finally {
      setRecomputing(false);
    }
  };

  const handleInlineParseResume = async (candidateId: string, resume: Resume, useAi: boolean) => {
    setParsingResume(true);
    try {
      const res = await apiFetch<{ resume: Resume }>('/api/hr/resumes/parse', {
        method: 'POST',
        body: JSON.stringify({
          candidateId,
          fileName: resume.fileName,
          fileType: resume.fileType,
          rawText: resume.rawText,
          useAi,
        }),
      });
      notify(
        'Semantic resume evidence refreshed',
        'success',
        `${res.resume.evidenceLines.length} evidence span(s) extracted (${res.resume.parsingStatus}).`
      );
      setSelectedResumeId(res.resume.id);
      loadAll();
    } catch (err) {
      notify('Resume parsing failed', 'error', (err as Error).message);
    } finally {
      setParsingResume(false);
    }
  };

  const activeResume = resumes.find((r) => r.id === selectedResumeId) || resumes[0];
  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return { jobs: [] as Job[], candidates: [] as Candidate[], apps: [] as Application[] };
    return {
      jobs: jobs.filter((j) => j.title.toLowerCase().includes(q) || j.department.toLowerCase().includes(q)).slice(0, 3),
      candidates: candidates.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.skills.some((s) => s.toLowerCase().includes(q))).slice(0, 3),
      apps: applications.filter((a) => a.candidateName.toLowerCase().includes(q) || a.jobTitle.toLowerCase().includes(q)).slice(0, 4),
    };
  }, [globalSearch, jobs, candidates, applications]);

  const hasSearchHits = searchResults.jobs.length > 0 || searchResults.candidates.length > 0 || searchResults.apps.length > 0;
  const flatHrNav = HR_NAV.flatMap((n) => (n.children ? [n, ...n.children] : [n]));
  const currentNav = flatHrNav.find((n) => n.path === path) || HR_NAV[0];

  const trendSeries = useMemo(() => {
    if (!dash) return [];
    if (dashRange === '3m') return dash.hiringTrend.slice(-3);
    return dash.hiringTrend;
  }, [dash, dashRange]);

  const sourceTotal = useMemo(() => {
    if (!dash) return 0;
    return dash.sourceBreakdown.reduce((acc, s) => acc + s.value, 0);
  }, [dash]);

  const maxFunnelCount = useMemo(() => {
    if (!dash || dash.funnel.length === 0) return 1;
    return Math.max(...dash.funnel.map((f) => f.count), 1);
  }, [dash]);

  const shortlistRate = useMemo(() => {
    if (!dash || !dash.kpis.totalApplicants) return 0;
    return Math.round(((dash.kpis.shortlisted + dash.kpis.hires) / dash.kpis.totalApplicants) * 100);
  }, [dash]);

  const pendingReviewApps = useMemo(() => {
    return applications
      .filter((a) => a.matching?.eligibilityStatus === 'manual_review' || a.stage === 'eligibility_review' || a.stage === 'new')
      .slice(0, 4);
  }, [applications]);

  if (!hasPortal('hr')) {
    return (
      <PermissionDeniedState
        message="This workspace is strictly restricted to authorised HR Portal accounts."
        action={
          <button
            type="button"
            onClick={() => navigate('/login/hr')}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-[#063B47] text-white"
          >
            Go to HR Sign In
          </button>
        }
      />
    );
  }

  return (
    <PortalShell
      portal="hr"
      portalTitle="HR Portal"
      navItems={HR_NAV}
      pageTitle={currentNav.label}
      pageSubtitle="End-to-end recruitment lifecycle with explainable rules and human control"
      headerAction={
        <div className="flex items-center gap-2">
          <div className="relative hidden sm:block">
            <Search className="w-3.5 h-3.5 text-[#526872] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={globalSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search jobs, candidates..."
              className="w-52 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] pl-8 pr-3 py-1.5 text-xs text-[#063B47] focus:outline-none focus:border-[#0D6472]"
            />
            {searchFocused && globalSearch.trim().length > 0 && (
              <div className="absolute right-0 mt-1.5 w-72 rounded-xl bg-white border border-[#DCE7EE] shadow-lg z-40 p-2 space-y-2">
                {!hasSearchHits ? (
                  <p className="text-xs text-[#526872] px-2.5 py-2">No matches for &ldquo;{globalSearch}&rdquo;</p>
                ) : (
                  <>
                    {searchResults.apps.length > 0 && (
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#526872] px-2 pb-1">Screening Queue</p>
                        {searchResults.apps.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onMouseDown={() => {
                              setSelectedAppId(a.id);
                              navigate('/hr/matching');
                              setGlobalSearch('');
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F3F8FB] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#063B47] truncate">{a.candidateName}</p>
                              <p className="text-[11px] text-[#526872] truncate">{a.jobTitle}</p>
                            </div>
                            <span className="font-mono text-xs font-semibold text-[#1D8F59] shrink-0">{a.matching?.matchPercentage ?? '—'}%</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.jobs.length > 0 && (
                      <div className="border-t border-[#E7F0F5] pt-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#526872] px-2 pb-1">Jobs</p>
                        {searchResults.jobs.map((j) => (
                          <button
                            key={j.id}
                            type="button"
                            onMouseDown={() => {
                              navigate('/hr/jobs');
                              setGlobalSearch('');
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F3F8FB]"
                          >
                            <p className="text-xs font-medium text-[#063B47]">{j.title}</p>
                            <p className="text-[11px] text-[#526872]">{j.department} · {j.location}</p>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.candidates.length > 0 && (
                      <div className="border-t border-[#E7F0F5] pt-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#526872] px-2 pb-1">Candidates</p>
                        {searchResults.candidates.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={() => {
                              navigate('/hr/candidates');
                              setGlobalSearch('');
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F3F8FB]"
                          >
                            <p className="text-xs font-medium text-[#063B47]">{c.name}</p>
                            <p className="text-[11px] text-[#526872] truncate">{c.email}</p>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <button type="button" onClick={loadAll} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#DCE7EE] bg-white text-[#526872] hover:text-[#063B47]">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : error || !dash ? (
        <ErrorState message={error || 'Failed to load HR data.'} onRetry={loadAll} />
      ) : (
        <>
          {path === '/hr' && (
            <div className="space-y-6">
              <StageSlaBanner compact onNudgeSent={loadAll} />
              {!checklistDismissed && (() => {
                const steps = [
                  { id: 'jobs', label: 'Create an active job requisition', done: jobs.length > 0, target: '/hr/jobs' },
                  { id: 'cands', label: 'Review parsed candidates & screening', done: candidates.length > 0, target: '/hr/candidates' },
                  { id: 'interviews', label: 'Schedule an interview & share .ICS invite', done: interviews.length > 0, target: '/hr/interviews' },
                  { id: 'intel', label: 'Configure scoring rubrics & review MP4s', done: false, target: '/hr/interview-intelligence' },
                  { id: 'offers', label: 'Draft & release an offer letter PDF', done: offers.length > 0, target: '/hr/offers' },
                ];
                const doneCount = steps.filter((s) => s.done).length;
                return (
                  <div className="glass-panel rounded-2xl p-5 space-y-3 border border-[#DCE7EE]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-mono uppercase tracking-wider text-[#0D6472] font-bold">
                          Guided Setup Checklist · {doneCount}/{steps.length} complete
                        </p>
                        <h2 className="text-sm font-bold text-[#063B47] mt-0.5">Launch your end-to-end hiring workspace</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setChecklistDismissed(true);
                          window.localStorage.setItem('nakshatara_hr_checklist_dismissed', '1');
                        }}
                        className="text-xs font-semibold text-[#526872] hover:text-[#063B47]"
                      >
                        Dismiss
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                      {steps.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => navigate(s.target)}
                          className={`rounded-xl border px-3 py-2.5 text-left text-xs transition-colors flex items-start gap-2 ${
                            s.done
                              ? 'bg-[#E8F8F0] border-[#BCEAD2] text-[#146B41]'
                              : 'bg-[#F3F8FB] border-[#DCE7EE] text-[#063B47] hover:border-[#0D6472]'
                          }`}
                        >
                          <span className={`w-4 h-4 rounded-full shrink-0 mt-0.5 flex items-center justify-center text-[10px] font-bold ${
                            s.done ? 'bg-[#2BB673] text-white' : 'border border-[#93AAB5] text-[#526872]'
                          }`}>
                            {s.done ? '✓' : '·'}
                          </span>
                          <span className="font-semibold leading-snug">{s.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {/* Primary KPI cards matching NISI executive dashboard blueprint */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Total Jobs',
                    val: dash.kpis.activeOpenings,
                    sub: `${jobs.length} total requisitions`,
                    icon: Briefcase,
                    iconBg: 'bg-[#E7F3F8]',
                    iconColor: 'text-[#0D6472]',
                    target: '/hr/jobs',
                  },
                  {
                    label: 'Total Candidates',
                    val: dash.kpis.totalApplicants,
                    sub: `${candidates.length} active profiles`,
                    icon: Users,
                    iconBg: 'bg-[#E7F6EF]',
                    iconColor: 'text-[#1D8F59]',
                    target: '/hr/candidates',
                  },
                  {
                    label: 'Upcoming Interviews',
                    val: dash.kpis.upcomingInterviews,
                    sub: `${interviews.length} scheduled rounds`,
                    icon: Calendar,
                    iconBg: 'bg-[#FEF7DE]',
                    iconColor: 'text-[#A67806]',
                    target: '/hr/interviews',
                  },
                  {
                    label: 'Shortlist & Hiring Rate',
                    val: `${shortlistRate}%`,
                    sub: `${dash.kpis.shortlisted} shortlisted · ${dash.kpis.hires} hired`,
                    icon: TrendingUp,
                    iconBg: 'bg-[#E8F4FD]',
                    iconColor: 'text-[#1D74B8]',
                    target: '/hr/analytics',
                  },
                ].map((k) => {
                  const Icon = k.icon;
                  return (
                    <button
                      key={k.label}
                      type="button"
                      onClick={() => navigate(k.target)}
                      className="glass-panel rounded-2xl p-5 text-left hover:border-[#0D6472]/45 transition-all group"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${k.iconBg}`}>
                          <Icon className={`w-5 h-5 ${k.iconColor}`} />
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#93AAB5] group-hover:text-[#063B47] group-hover:translate-x-0.5 transition-all" />
                      </div>
                      <p className="text-xs font-medium text-[#526872] mt-4">{k.label}</p>
                      <p className="font-mono text-3xl font-bold text-[#063B47] mt-1 tabular-nums">{k.val}</p>
                      <p className="text-[11px] text-[#526872] mt-1">{k.sub}</p>
                    </button>
                  );
                })}
              </div>

              {/* Secondary operational metrics strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {[
                  { label: 'AI-Screened', val: dash.kpis.aiScreened, icon: Sparkles, color: 'text-[#0D6472]', target: '/hr/matching' },
                  { label: 'Pending Reviews', val: dash.kpis.pendingReviews, icon: AlertTriangle, color: 'text-[#A67806]', target: '/hr/matching' },
                  { label: 'Pending Approvals', val: dash.kpis.pendingApprovals, icon: Clock, color: 'text-[#2896E6]', target: '/hr/offers' },
                  { label: 'Offers Released', val: dash.kpis.offersReleased, icon: CheckCircle2, color: 'text-[#1D8F59]', target: '/hr/offers' },
                  { label: 'Active Automations', val: `${dash.activeAutomations}/${dash.totalAutomations}`, icon: Bot, color: 'text-[#063B47]', target: '/hr/workflows' },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => navigate(m.target)}
                      className="glass-panel rounded-xl px-4 py-3 text-left flex items-center justify-between gap-2 hover:border-[#0D6472]/40 transition-colors"
                    >
                      <div>
                        <p className="text-[11px] text-[#526872]">{m.label}</p>
                        <p className="font-mono text-lg font-semibold text-[#063B47] tabular-nums mt-0.5">{m.val}</p>
                      </div>
                      <Icon className={`w-4 h-4 shrink-0 ${m.color}`} />
                    </button>
                  );
                })}
              </div>

              {/* Charts Row: Recruitment Overview + Application Source */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 glass-panel rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="text-base font-semibold text-[#063B47]">Recruitment Overview</h2>
                      <p className="text-xs text-[#526872]">Applicants, screened candidates, and hires over time</p>
                    </div>
                    <div className="inline-flex rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-0.5">
                      {(['3m', '6m', 'all'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setDashRange(r)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            dashRange === r ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                          }`}
                        >
                          {r === 'all' ? 'All' : r.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={trendSeries}>
                        <defs>
                          <linearGradient id="hrApplicantsGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#063B47" stopOpacity={0.18} />
                            <stop offset="95%" stopColor="#063B47" stopOpacity={0.01} />
                          </linearGradient>
                          <linearGradient id="hrScreenedGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#2896E6" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#2896E6" stopOpacity={0.01} />
                          </linearGradient>
                          <linearGradient id="hrHiredGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#2BB673" stopOpacity={0.22} />
                            <stop offset="95%" stopColor="#2BB673" stopOpacity={0.01} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#E7F0F5" vertical={false} />
                        <XAxis dataKey="month" stroke="#526872" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#526872" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #DCE7EE', borderRadius: 10, color: '#063B47' }} />
                        <Area type="monotone" dataKey="applicants" stroke="#063B47" strokeWidth={2.2} fill="url(#hrApplicantsGrad)" name="Applicants" />
                        <Area type="monotone" dataKey="screened" stroke="#2896E6" strokeWidth={2} fill="url(#hrScreenedGrad)" name="Screened" />
                        <Area type="monotone" dataKey="hired" stroke="#2BB673" strokeWidth={2} fill="url(#hrHiredGrad)" name="Hired" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-wrap items-center gap-5 mt-3 text-xs text-[#526872]">
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#063B47]" /> Applicants</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#2896E6]" /> Screened</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#2BB673]" /> Hired</span>
                  </div>
                </div>

                <div className="lg:col-span-5 glass-panel rounded-2xl p-6 flex flex-col">
                  <div className="mb-3">
                    <h2 className="text-base font-semibold text-[#063B47]">Application Source</h2>
                    <p className="text-xs text-[#526872]">Distribution across hiring channels</p>
                  </div>
                  <div className="flex-1 flex flex-col sm:flex-row items-center justify-center gap-5">
                    <div className="w-48 h-48 shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={dash.sourceBreakdown}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={50}
                            outerRadius={80}
                            paddingAngle={3}
                            stroke="none"
                          >
                            {dash.sourceBreakdown.map((_, idx) => (
                              <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #DCE7EE', borderRadius: 10, color: '#063B47' }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="w-full space-y-2.5">
                      {dash.sourceBreakdown.map((s, idx) => {
                        const pct = sourceTotal > 0 ? Math.round((s.value / sourceTotal) * 100) : 0;
                        return (
                          <div key={s.name} className="flex items-center justify-between gap-3 text-xs">
                            <span className="inline-flex items-center gap-2 text-[#0C232B] font-medium">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                              {s.name}
                            </span>
                            <span className="font-mono text-[#526872] tabular-nums">
                              <strong className="text-[#063B47]">{pct}%</strong> ({s.value})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Actionable Operations Row: Funnel + Upcoming Interviews + Pending Reviews */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-4 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Recruitment Funnel</h2>
                    <button type="button" onClick={() => navigate('/hr/pipeline')} className="text-xs font-medium text-[#0D6472] hover:underline">Pipeline</button>
                  </div>
                  <div className="space-y-3">
                    {dash.funnel.map((stage, idx) => {
                      const pct = Math.max(8, Math.round((stage.count / maxFunnelCount) * 100));
                      return (
                        <div key={stage.stage} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="capitalize text-[#0C232B] font-medium">{stage.stage.replace('_', ' ')}</span>
                            <span className="font-mono font-semibold text-[#063B47] tabular-nums">{stage.count}</span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[#E7F0F5] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-4 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Upcoming Interviews</h2>
                    <button type="button" onClick={() => navigate('/hr/interviews')} className="text-xs font-medium text-[#0D6472] hover:underline">Schedule</button>
                  </div>
                  {dash.upcomingInterviews.length === 0 ? (
                    <p className="text-xs text-[#526872] py-6 text-center">No upcoming interviews scheduled.</p>
                  ) : (
                    <div className="space-y-3">
                      {dash.upcomingInterviews.slice(0, 4).map((iv) => (
                        <div key={iv.id} className="flex items-start justify-between gap-3 py-2.5 border-b border-[#E7F0F5] last:border-b-0">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#063B47] truncate">{iv.candidateName}</p>
                            <p className="text-xs text-[#526872] truncate">{iv.jobTitle} · {iv.round}</p>
                            <p className="text-[11px] font-mono text-[#0D6472] mt-0.5">{iv.scheduledDate} · {iv.scheduledTime}</p>
                          </div>
                          <span className="text-[11px] font-medium text-[#526872] shrink-0">{iv.mode}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Pending Screening Reviews</h2>
                    <button type="button" onClick={() => navigate('/hr/matching')} className="text-xs font-medium text-[#0D6472] hover:underline">Workstation</button>
                  </div>
                  {pendingReviewApps.length === 0 ? (
                    <div className="py-6 text-center space-y-2">
                      <CheckCircle2 className="w-6 h-6 text-[#2BB673] mx-auto" />
                      <p className="text-xs text-[#526872]">All applications have been reviewed.</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {pendingReviewApps.map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-3 py-2.5 border-b border-[#E7F0F5] last:border-b-0">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#063B47] truncate">{a.candidateName}</p>
                            <p className="text-xs text-[#526872] truncate">{a.jobTitle} · <span className="font-mono text-[#1D8F59]">{a.matching?.matchPercentage ?? '—'}%</span></p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAppId(a.id);
                              navigate('/hr/matching');
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#063B47] hover:bg-[#0D6472] text-white shrink-0"
                          >
                            Review
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Rule-Based Matches & Quick Actions */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Top Rule-Based Matches</h2>
                    <button type="button" onClick={() => navigate('/hr/matching')} className="text-xs font-medium text-[#0D6472] hover:underline">Open AI Screening</button>
                  </div>
                  <div className="space-y-3">
                    {dash.recommendations.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-3 py-2.5 border-b border-[#E7F0F5] last:border-b-0">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#063B47] truncate">{a.candidateName}</p>
                          <p className="text-xs text-[#526872] truncate">{a.jobTitle} · {a.source}</p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-sm font-bold text-[#1D8F59] tabular-nums">{a.matching?.matchPercentage}%</span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAppId(a.id);
                              navigate('/hr/matching');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DCE7EE] text-[11px] font-medium text-[#063B47] hover:bg-[#F3F8FB]"
                          >
                            <UserCheck className="w-3 h-3" /> Screen
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="lg:col-span-5 glass-panel rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-[#063B47]">Quick Actions</h2>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button type="button" onClick={() => { navigate('/hr/jobs'); setJdModalOpen(true); }} className="p-4 rounded-xl border border-[#0D6472]/30 bg-[#E7F3F8] text-left hover:bg-[#D6ECF5] transition-colors">
                      <Plus className="w-4 h-4 text-[#0D6472]" />
                      <p className="text-sm font-medium text-[#063B47] mt-2">Create Job + AI JD</p>
                    </button>
                    <button type="button" onClick={() => navigate('/hr/matching')} className="p-4 rounded-xl border border-[#DCE7EE] hover:border-[#0D6472]/50 text-left">
                      <Scale className="w-4 h-4 text-[#1D8F59]" />
                      <p className="text-sm font-medium text-[#063B47] mt-2">AI Screening Desk</p>
                    </button>
                    <button type="button" onClick={() => navigate('/hr/candidates')} className="p-4 rounded-xl border border-[#DCE7EE] hover:border-[#0D6472]/50 text-left">
                      <FileSearch className="w-4 h-4 text-[#0D6472]" />
                      <p className="text-sm font-medium text-[#063B47] mt-2">Parse Resume</p>
                    </button>
                    <button type="button" onClick={handleExportCsv} className="p-4 rounded-xl border border-[#DCE7EE] hover:border-[#0D6472]/50 text-left">
                      <Download className="w-4 h-4 text-[#A67806]" />
                      <p className="text-sm font-medium text-[#063B47] mt-2">Export CSV Report</p>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {path === '/hr/jobs' && (
            <div className="space-y-6">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setJdModalOpen((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-[#063B47] hover:bg-[#0D6472] text-white"
                >
                  <Plus className="w-4 h-4" /> Create Job Requisition
                </button>
              </div>

              {jdModalOpen && (
                <form onSubmit={handleCreateJob} className="glass-panel rounded-2xl p-6 space-y-4 border border-[#0D6472]/35">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-[#063B47]">AI Job Description Builder</h2>
                    <button
                      type="button"
                      disabled={jdGenerating}
                      onClick={handleGenerateJd}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0D6472] hover:bg-[#063B47] text-white disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {jdGenerating ? 'Generating...' : 'Generate Draft with AI'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input required placeholder="Role Title" value={jdForm.title} onChange={(e) => setJdForm({ ...jdForm, title: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <input required placeholder="Department" value={jdForm.department} onChange={(e) => setJdForm({ ...jdForm, department: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <input required placeholder="Location" value={jdForm.location} onChange={(e) => setJdForm({ ...jdForm, location: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <input placeholder="Required skills (comma-separated)" value={jdForm.skillsText} onChange={(e) => setJdForm({ ...jdForm, skillsText: e.target.value })} className="sm:col-span-2 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <input type="date" value={jdForm.deadline} onChange={(e) => setJdForm({ ...jdForm, deadline: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                  </div>
                  <textarea
                    required
                    minLength={20}
                    rows={4}
                    placeholder="Role description (write manually or click Generate Draft with AI)..."
                    value={jdForm.description}
                    onChange={(e) => setJdForm({ ...jdForm, description: e.target.value })}
                    className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm"
                  />
                  {jdForm.missingInfoFlags.length > 0 && (
                    <div className="text-xs text-[#A67806] bg-[#F0C43C]/18 rounded-lg p-3">
                      Missing info flags: {jdForm.missingInfoFlags.join(' · ')}
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs text-[#526872]">
                      <input type="checkbox" checked={jdForm.publishNow} onChange={(e) => setJdForm({ ...jdForm, publishNow: e.target.checked })} />
                      Submit for publishing (follows Admin approval policy)
                    </label>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setJdModalOpen(false)} className="px-4 py-2 rounded-lg text-xs border border-[#DCE7EE] text-[#526872]">Cancel</button>
                      <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2BB673] text-white">Save Requisition</button>
                    </div>
                  </div>
                </form>
              )}

              <DataTable
                rows={jobs}
                searchFilter={(j, q) => j.title.toLowerCase().includes(q) || j.department.toLowerCase().includes(q) || j.code.toLowerCase().includes(q)}
                columns={[
                  { key: 'title', header: 'Role', sortable: true, sortValue: (j) => j.title, render: (j) => <div><p className="font-medium text-[#063B47]">{j.title}</p><p className="text-xs font-mono text-[#526872]">{j.code} · {j.location}</p></div> },
                  { key: 'dept', header: 'Department', render: (j) => <span className="text-[#526872]">{j.department}</span> },
                  { key: 'type', header: 'Type', render: (j) => <span className="text-[#526872]">{j.employmentType}</span> },
                  { key: 'openings', header: 'Openings', align: 'right', render: (j) => <span className="font-mono">{j.openings}</span> },
                  { key: 'status', header: 'Status', render: (j) => <StatusLabel status={j.status} tone={j.status === 'active' ? 'success' : j.status === 'pending_approval' ? 'warning' : 'muted'} /> },
                  {
                    key: 'act',
                    header: 'Action',
                    align: 'right',
                    render: (j) => (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/hr/jobs/${j.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: j.status === 'active' ? 'paused' : 'active' }) });
                            notify('Job status updated', 'success');
                            loadAll();
                          } catch (err) {
                            notify('Permission denied', 'error', (err as Error).message);
                          }
                        }}
                        className="text-xs text-[#0D6472] hover:underline"
                      >
                        {j.status === 'active' ? 'Pause' : 'Activate'}
                      </button>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {path === '/hr/candidates' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#063B47]">Bulk Operations &amp; Cloud Sync</h2>
                  <p className="text-xs text-[#526872]">Import CSV rosters with duplicate merging or sync jobs, candidates, and offers to Firestore.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkCsvOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D6472] hover:bg-[#063B47] text-white text-xs font-semibold"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Bulk CSV Import
                  </button>
                  <button
                    type="button"
                    disabled={cloudSyncing}
                    onClick={async () => {
                      setCloudSyncing(true);
                      try {
                        const res = await syncCoreWorkspaceToCloud({ jobs, candidates, offers });
                        notify(
                          'Synced workspace summaries to Firestore',
                          'success',
                          `${res.jobs} jobs · ${res.candidates} candidates · ${res.offers} offers`
                        );
                      } catch (err) {
                        notify('Cloud sync skipped', 'error', (err as Error).message);
                      } finally {
                        setCloudSyncing(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCE7EE] bg-[#F3F8FB] hover:bg-[#E7F3F8] text-[#063B47] text-xs font-semibold disabled:opacity-50"
                  >
                    <Cloud className="w-3.5 h-3.5 text-[#0D6472]" />
                    {cloudSyncing ? 'Syncing…' : 'Sync to Firestore'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/hr/candidates/source', {
                        method: 'POST',
                        body: JSON.stringify({
                          ...sourceForm,
                          skills: sourceForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
                        }),
                      });
                      notify('Candidate imported from authorised source', 'success');
                      setSourceForm({ ...sourceForm, name: '', email: '' });
                      loadAll();
                    } catch (err) {
                      notify('Import blocked', 'error', (err as Error).message);
                    }
                  }}
                  className="glass-panel rounded-2xl p-6 space-y-3"
                >
                  <h2 className="text-base font-semibold text-[#063B47]">Authorised Sourcing &amp; Duplicate Check</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <input required placeholder="Full Name" value={sourceForm.name} onChange={(e) => setSourceForm({ ...sourceForm, name: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <input type="email" required placeholder="Email (duplicate checked)" value={sourceForm.email} onChange={(e) => setSourceForm({ ...sourceForm, email: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <select value={sourceForm.source} onChange={(e) => setSourceForm({ ...sourceForm, source: e.target.value as Candidate['source'] })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm text-[#063B47]">
                      <option>Referral</option>
                      <option>LinkedIn Authorised</option>
                      <option>Campus Drive</option>
                      <option>Agency Partner</option>
                      <option>Career Portal</option>
                    </select>
                    <select value={sourceForm.jobId} onChange={(e) => setSourceForm({ ...sourceForm, jobId: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm text-[#063B47]">
                      {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
                    </select>
                  </div>
                  <input placeholder="Skills (comma-separated)" value={sourceForm.skillsText} onChange={(e) => setSourceForm({ ...sourceForm, skillsText: e.target.value })} className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                  <label className="flex items-center gap-2 text-xs text-[#526872]">
                    <input type="checkbox" checked={sourceForm.consentConfirmed} onChange={(e) => setSourceForm({ ...sourceForm, consentConfirmed: e.target.checked })} />
                    Confirm authorised source &amp; candidate data permission
                  </label>
                  <button type="submit" className="w-full py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Import Candidate</button>
                </form>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const res = await apiFetch<{ resume: Resume }>('/api/hr/resumes/parse', { method: 'POST', body: JSON.stringify(parseForm) });
                      notify('Resume processed', 'success', `Status: ${res.resume.parsingStatus}`);
                      setSelectedResumeId(res.resume.id);
                      loadAll();
                    } catch (err) {
                      notify('Parsing failed', 'error', (err as Error).message);
                    }
                  }}
                  className="glass-panel rounded-2xl p-6 space-y-3"
                >
                  <h2 className="text-base font-semibold text-[#063B47]">Resume Upload &amp; Parsing</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <select value={parseForm.candidateId} onChange={(e) => setParseForm({ ...parseForm, candidateId: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm text-[#063B47]">
                      {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <input required placeholder="resume.pdf" value={parseForm.fileName} onChange={(e) => setParseForm({ ...parseForm, fileName: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                  </div>
                  <textarea
                    required
                    minLength={10}
                    rows={3}
                    placeholder="Paste resume text (or load a PDF/DOCX extract)..."
                    value={parseForm.rawText}
                    onChange={(e) => setParseForm({ ...parseForm, rawText: e.target.value })}
                    className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-xs font-mono"
                  />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs text-[#526872]">
                      <input type="checkbox" checked={parseForm.useAi} onChange={(e) => setParseForm({ ...parseForm, useAi: e.target.checked })} />
                      Use Gemini extraction (otherwise deterministic parser)
                    </label>
                    <button type="submit" className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#063B47] text-white">Parse Resume</button>
                  </div>
                </form>
              </div>

              {activeResume && (
                <div className="glass-panel rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-semibold text-[#063B47]">Evidence Beside Source Text — {activeResume.fileName}</h3>
                      <p className="text-xs text-[#526872]">Status: <StatusLabel status={activeResume.parsingStatus} tone={activeResume.parsingStatus === 'parsed' ? 'success' : 'warning'} /></p>
                    </div>
                    <select value={selectedResumeId} onChange={(e) => setSelectedResumeId(e.target.value)} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs text-[#063B47]">
                      {resumes.map((r) => <option key={r.id} value={r.id}>{r.fileName}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4">
                      <p className="text-xs font-medium text-[#526872] mb-2">Source Text</p>
                      <pre className="text-xs text-[#0C232B] whitespace-pre-wrap font-mono leading-relaxed">{activeResume.rawText}</pre>
                    </div>
                    <div className="rounded-xl bg-[#F3F8FB] border border-[#DCE7EE] p-4 space-y-3">
                      <p className="text-xs font-medium text-[#0D6472]">Extracted Evidence</p>
                      {activeResume.evidenceLines.map((ev, i) => (
                        <div key={i} className="text-xs border-b border-[#E7F0F5] pb-2">
                          <span className="font-medium text-[#063B47]">{ev.field}</span> · <span className="font-mono text-[#1D8F59]">{Math.round(ev.confidence * 100)}%</span>
                          <p className="text-[#526872] mt-0.5">“{ev.snippet}”</p>
                        </div>
                      ))}
                      {activeResume.parsingWarnings.length > 0 && (
                        <div className="text-xs text-[#A67806] bg-[#F0C43C]/18 rounded-lg p-2.5">
                          {activeResume.parsingWarnings.join(' ')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <DataTable
                rows={candidates}
                searchFilter={(c, q) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.skills.join(' ').toLowerCase().includes(q)}
                columns={[
                  { key: 'name', header: 'Candidate', sortable: true, sortValue: (c) => c.name, render: (c) => <div><p className="font-medium text-[#063B47]">{c.name}</p><p className="text-xs text-[#526872]">{c.email}</p></div> },
                  { key: 'source', header: 'Source', render: (c) => <span className="text-xs text-[#526872]">{c.source}</span> },
                  { key: 'exp', header: 'Experience', align: 'right', render: (c) => <span className="font-mono text-xs">{c.totalExperienceYears} yrs</span> },
                  { key: 'skills', header: 'Skills', render: (c) => <span className="text-xs text-[#526872]">{c.skills.slice(0, 4).join(', ')}</span> },
                ]}
              />
            </div>
          )}

          {path === '/hr/matching' && (
            <ScreeningWorkstation
              applications={applications}
              jobs={jobs}
              candidates={candidates}
              resumes={resumes}
              selectedAppId={selectedAppId || applications[0]?.id || ''}
              onSelectApp={(id) => setSelectedAppId(id)}
              onStageDecision={(appId, stage, reason) => handleStageChange(appId, stage, reason)}
              onBatchStageDecision={handleBatchStageChange}
              onExplainMatch={handleExplainMatch}
              onRecomputeMatch={handleRecomputeMatch}
              onParseResume={handleInlineParseResume}
              onJumpSchedule={(appId) => {
                setInterviewForm((prev) => ({ ...prev, applicationId: appId }));
                navigate('/hr/interviews');
              }}
              onGenerateCompareBrief={async (applicationIds, blind) => {
                try {
                  const res = await apiFetch<{
                    brief: {
                      headline: string;
                      neutralAnalysis: string;
                      differentiators: { label: string; highlight: string }[];
                      panelQuestions: string[];
                    };
                  }>('/api/hr/candidates/compare-brief', {
                    method: 'POST',
                    body: JSON.stringify({ applicationIds, blind }),
                  });
                  notify('AI panel brief generated', 'success');
                  return res.brief;
                } catch (err) {
                  notify('Panel brief failed', 'error', (err as Error).message);
                  return null;
                }
              }}
              explaining={explaining}
              recomputing={recomputing}
              parsingResume={parsingResume}
            />
          )}

          {path === '/hr/fairness' && <FairnessAuditLab jobs={jobs} />}

          {path === '/hr/pipeline' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-1 p-1 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE]">
                  <button type="button" onClick={() => setPipelineView('kanban')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${pipelineView === 'kanban' ? 'bg-[#063B47] text-white' : 'text-[#526872]'}`}>Kanban View</button>
                  <button type="button" onClick={() => setPipelineView('table')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${pipelineView === 'table' ? 'bg-[#063B47] text-white' : 'text-[#526872]'}`}>Table View</button>
                </div>
                <input
                  value={transitionReason}
                  onChange={(e) => setTransitionReason(e.target.value)}
                  placeholder="Documented reason for stage move (optional)"
                  className="w-72 rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-1.5 text-xs"
                />
              </div>

              {pipelineView === 'kanban' ? (
                <div className="flex gap-4 overflow-x-auto pb-4">
                  {PIPELINE_STAGES.slice(0, 7).map((stage) => {
                    const cards = applications.filter((a) => a.stage === stage);
                    return (
                      <div key={stage} className="w-64 shrink-0 glass-panel rounded-xl p-3.5 space-y-3">
                        <div className="flex items-center justify-between text-xs font-semibold text-[#063B47] capitalize">
                          <span>{stage.replace(/_/g, ' ')}</span>
                          <span className="font-mono text-[#526872]">{cards.length}</span>
                        </div>
                        {cards.map((c) => (
                          <div key={c.id} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] p-3 space-y-2">
                            <p className="text-sm font-medium text-[#063B47]">{c.candidateName}</p>
                            <p className="text-[11px] text-[#526872]">{c.jobTitle}</p>
                            <p className="font-mono text-[11px] text-[#1D8F59]">{c.matching?.matchPercentage ?? '—'}% rule match</p>
                            <select
                              value={c.stage}
                              onChange={(e) => handleStageChange(c.id, e.target.value as ApplicationStage)}
                              className="w-full rounded bg-[#F3F8FB] border border-[#DCE7EE] px-2 py-1 text-[11px] text-[#063B47]"
                            >
                              {PIPELINE_STAGES.map((st) => <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>)}
                            </select>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <DataTable
                  rows={applications}
                  searchFilter={(a, q) => a.candidateName.toLowerCase().includes(q) || a.jobTitle.toLowerCase().includes(q)}
                  columns={[
                    { key: 'cand', header: 'Candidate', render: (a) => <span className="font-medium text-[#063B47]">{a.candidateName}</span> },
                    { key: 'job', header: 'Job', render: (a) => <span className="text-[#526872]">{a.jobTitle}</span> },
                    { key: 'match', header: 'Match', align: 'right', sortable: true, sortValue: (a) => a.matching?.matchPercentage || 0, render: (a) => <span className="font-mono text-[#1D8F59]">{a.matching?.matchPercentage}%</span> },
                    { key: 'stage', header: 'Stage', render: (a) => <StatusLabel status={a.stage} tone={a.stage === 'rejected' ? 'error' : a.stage === 'offer' ? 'success' : 'info'} /> },
                    {
                      key: 'move',
                      header: 'Transition',
                      align: 'right',
                      render: (a) => (
                        <select
                          value={a.stage}
                          onChange={(e) => handleStageChange(a.id, e.target.value as ApplicationStage)}
                          className="rounded bg-[#F3F8FB] border border-[#DCE7EE] px-2 py-1 text-xs text-[#063B47]"
                        >
                          {PIPELINE_STAGES.map((st) => <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>)}
                        </select>
                      ),
                    },
                  ]}
                />
              )}
            </div>
          )}

          {path === '/hr/interviews' && (
            <div className="space-y-5">
              <div className="inline-flex flex-wrap rounded-xl bg-white border border-[#DCE7EE] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setInterviewTab('schedule')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    interviewTab === 'schedule'
                      ? 'bg-[#072D3C] text-white'
                      : 'text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  Schedule &amp; Scorecards
                </button>
                <button
                  type="button"
                  onClick={() => setInterviewTab('copilot')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    interviewTab === 'copilot'
                      ? 'bg-[#072D3C] text-white'
                      : 'text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  Live AI Copilot
                </button>
                <button
                  type="button"
                  onClick={() => setInterviewTab('mock_reports')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    interviewTab === 'mock_reports'
                      ? 'bg-[#072D3C] text-white'
                      : 'text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  AI Mock Reports
                </button>
                <button
                  type="button"
                  onClick={() => setInterviewTab('proctoring')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    interviewTab === 'proctoring'
                      ? 'bg-[#072D3C] text-white'
                      : 'text-[#526872] hover:text-[#072D3C]'
                  }`}
                >
                  ID &amp; Proctoring Monitor
                </button>
              </div>

              {interviewTab === 'proctoring' ? (
                <HrProctorMonitor />
              ) : interviewTab === 'mock_reports' ? (
                <HrMockReportsPanel />
              ) : interviewTab === 'copilot' ? (
                <LiveInterviewCopilot
                  applications={applications}
                  interviews={interviews}
                  onSavedNote={loadAll}
                />
              ) : (
                <InterviewScheduler
                  applications={applications}
                  interviews={interviews}
                  defaultApplicationId={interviewForm.applicationId}
                  onSchedule={async (payload) => {
                    try {
                      await apiFetch('/api/hr/interviews', {
                        method: 'POST',
                        body: JSON.stringify(payload),
                      });
                      notify('Interview scheduled', 'success', `${payload.round} booked for ${payload.scheduledDate} at ${payload.scheduledTime}.`);
                      loadAll();
                    } catch (err) {
                      notify('Scheduling failed', 'error', (err as Error).message);
                    }
                  }}
                  onUpdateInterview={async (interviewId, updates) => {
                    try {
                      await apiFetch(`/api/hr/interviews/${interviewId}`, {
                        method: 'PATCH',
                        body: JSON.stringify(updates),
                      });
                      notify(
                        'Interview updated',
                        'success',
                        updates.status ? `Status changed to ${updates.status.replace('_', ' ')}.` : 'New time slot saved.'
                      );
                      loadAll();
                    } catch (err) {
                      notify('Update failed', 'error', (err as Error).message);
                    }
                  }}
                  onSubmitScorecard={async (interviewId, payload) => {
                    try {
                      const res = await apiFetch<{ rating: number }>(`/api/hr/interviews/${interviewId}/scorecard`, {
                        method: 'POST',
                        body: JSON.stringify(payload),
                      });
                      notify('Interview scorecard recorded', 'success', `Overall rating: ${res.rating}/5 (${payload.recommendation.replace('_', ' ')}).`);
                      loadAll();
                    } catch (err) {
                      notify('Scorecard failed', 'error', (err as Error).message);
                    }
                  }}
                />
              )}
            </div>
          )}

          {path === '/hr/assessments' && (
            <DataTable
              rows={assessments}
              columns={[
                { key: 'title', header: 'Assessment', render: (a) => <div><p className="font-medium text-[#063B47]">{a.title}</p><p className="text-xs text-[#526872]">{a.type} · {a.jobTitle}</p></div> },
                { key: 'cand', header: 'Candidate', render: (a) => <span>{a.candidateName}</span> },
                { key: 'due', header: 'Due', render: (a) => <span className="font-mono text-xs text-[#526872]">{a.dueDate}</span> },
                { key: 'score', header: 'Internal Score', align: 'right', render: (a) => <span className="font-mono text-[#1D8F59]">{a.score ?? 'Pending'}</span> },
                { key: 'status', header: 'Status', render: (a) => <StatusLabel status={a.status} tone={a.status === 'submitted' ? 'success' : 'warning'} /> },
              ]}
            />
          )}

          {path === '/hr/offers' && (
            <OfferStudio
              applications={applications}
              offers={offers}
              approvals={approvals}
              onCreateOffer={async (payload) => {
                try {
                  await apiFetch('/api/hr/offers', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                  notify('Offer submitted for approval', 'success');
                  loadAll();
                } catch (err) {
                  notify('Offer creation failed', 'error', (err as Error).message);
                }
              }}
              onDraftLetter={async (payload) => {
                return apiFetch<{ letter: string; source: string }>('/api/hr/offers/draft-letter', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
              }}
              onReleaseOffer={async (offerId, letterText) => {
                try {
                  await apiFetch(`/api/hr/offers/${offerId}/release`, {
                    method: 'POST',
                    body: JSON.stringify(letterText ? { letterText } : {}),
                  });
                  notify('Offer released to candidate', 'success');
                  loadAll();
                } catch (err) {
                  notify('Release failed', 'error', (err as Error).message);
                }
              }}
              onDownloadPdf={async (offerId, candidateName) => {
                try {
                  const res = await fetch(`/api/hr/offers/${encodeURIComponent(offerId)}/pdf`, {
                    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
                  });
                  if (!res.ok) throw new Error('Unable to generate PDF offer letter.');
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `nakshatara-offer-${candidateName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  notify('Offer PDF downloaded', 'success');
                } catch (err) {
                  notify('PDF download failed', 'error', (err as Error).message);
                }
              }}
              onDecideApproval={async (approvalId, status) => {
                try {
                  await apiFetch(`/api/hr/approvals/${approvalId}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status }),
                  });
                  notify(`Approval ${status}`, status === 'approved' ? 'success' : 'warning');
                  loadAll();
                } catch (err) {
                  notify('Permission denied', 'error', (err as Error).message);
                }
              }}
            />
          )}

          {path === '/hr/messages' && <LiveMessagingHub portal="hr" />}

          {path === '/hr/communications' && (
            <div className="space-y-5">
              <div className="inline-flex rounded-xl bg-white border border-[#DCE7EE] p-1">
                <button
                  type="button"
                  onClick={() => setCommTab('campaigns')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    commTab === 'campaigns' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  Bulk Outreach Campaigns
                </button>
                <button
                  type="button"
                  onClick={() => setCommTab('single')}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    commTab === 'single' ? 'bg-[#063B47] text-white' : 'text-[#526872] hover:text-[#063B47]'
                  }`}
                >
                  Single Email &amp; Dispatch Logs
                </button>
              </div>

              {commTab === 'campaigns' ? (
                <OutreachCampaigns
                  candidates={candidates}
                  applications={applications}
                  onDispatched={() => void loadAll()}
                />
              ) : (
                <div className="space-y-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await apiFetch('/api/hr/communications/send', { method: 'POST', body: JSON.stringify(commForm) });
                      notify('Communication logged & sent', 'success');
                      setCommForm({ ...commForm, subject: '' });
                      loadAll();
                    }}
                    className="glass-panel rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-3 gap-3"
                  >
                    <input type="email" required value={commForm.to} onChange={(e) => setCommForm({ ...commForm, to: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <input required placeholder="Email subject" value={commForm.subject} onChange={(e) => setCommForm({ ...commForm, subject: e.target.value })} className="rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3 py-2 text-sm" />
                    <button type="submit" className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#063B47] text-white">Send Update</button>
                  </form>
                  <DataTable
                    rows={emailLogs}
                    columns={[
                      { key: 'to', header: 'Recipient', render: (e) => <span className="font-mono text-xs text-[#063B47]">{e.to}</span> },
                      { key: 'sub', header: 'Subject', render: (e) => <span className="text-[#526872]">{e.subject}</span> },
                      { key: 'status', header: 'Status', render: (e) => <StatusLabel status={e.status} tone="success" /> },
                      { key: 'ts', header: 'Sent', align: 'right', render: (e) => <span className="font-mono text-xs text-[#526872]">{new Date(e.timestamp).toLocaleString()}</span> },
                    ]}
                  />
                </div>
              )}
            </div>
          )}

          {path === '/hr/agents' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {agents.map((ag) => (
                  <div key={ag.id} className="glass-panel rounded-xl p-5 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#063B47]">{ag.name}</h3>
                        <StatusLabel status={ag.enabledByAdmin ? ag.status : 'admin_disabled'} tone={ag.enabledByAdmin && ag.activeInHr ? 'success' : 'warning'} />
                      </div>
                      <p className="text-xs text-[#526872] mt-1.5 leading-relaxed">{ag.purpose}</p>
                      <p className="text-[11px] font-mono text-[#526872] mt-2 tabular-nums">
                        {ag.runsLast30Days} runs · {ag.confidenceAverage}% avg confidence · {ag.pendingReviewCount} review queue
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!ag.enabledByAdmin}
                      onClick={async () => {
                        try {
                          await apiFetch(`/api/hr/agents/${ag.id}`, { method: 'PATCH', body: JSON.stringify({ activeInHr: !ag.activeInHr }) });
                          notify('Agent state updated', 'success', ag.name);
                          loadAll();
                        } catch (err) {
                          notify('Blocked by policy', 'error', (err as Error).message);
                        }
                      }}
                      className="py-1.5 rounded-lg text-xs font-medium border border-[#DCE7EE] hover:border-[#0D6472] disabled:opacity-40"
                    >
                      {ag.activeInHr ? 'Pause in HR' : 'Resume in HR'}
                    </button>
                  </div>
                ))}
              </div>
              <div className="glass-panel rounded-2xl p-6">
                <h2 className="text-base font-semibold text-[#063B47] mb-4">Agent Execution Log (Reversible Actions)</h2>
                <div className="space-y-3 text-xs">
                  {agentLogs.map((l) => (
                    <div key={l.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 border-b border-[#E7F0F5] last:border-b-0">
                      <div>
                        <span className="font-semibold text-[#063B47]">{l.agentName}</span> · <span>{l.action}</span>
                        <p className="text-[#526872] mt-0.5">{l.reason}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <StatusLabel status={l.status} tone={l.status === 'success' ? 'success' : l.status === 'reverted' ? 'muted' : 'warning'} />
                        {l.reversible && l.status !== 'reverted' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/hr/agent-logs/${l.id}/revert`, { method: 'POST' });
                              notify('Agent action reverted', 'success');
                              loadAll();
                            }}
                            className="text-[#0D6472] hover:underline"
                          >
                            Revert
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {path === '/hr/workflows' && (
            <WorkflowBuilder
              workflows={workflows}
              applications={applications}
              onChanged={loadAll}
            />
          )}

          {path === '/hr/analytics' && (
            <HrAnalyticsDashboard
              jobs={jobs}
              candidates={candidates}
              applications={applications}
              interviews={interviews}
              offers={offers}
              hiringTrend={dash.hiringTrend}
              sourceBreakdown={dash.sourceBreakdown}
              onExportCsv={handleExportCsv}
              onOpenInterviews={() => navigate('/hr/interviews')}
            />
          )}

          {path === '/hr/team' && (
            <DataTable
              rows={team}
              columns={[
                { key: 'name', header: 'Team Member', render: (u) => <div><p className="font-medium text-[#063B47]">{u.name}</p><p className="text-xs text-[#526872]">{u.email}</p></div> },
                { key: 'title', header: 'Title', render: (u) => <span className="text-[#526872]">{u.title}</span> },
                { key: 'status', header: 'Status', render: (u) => <StatusLabel status={u.status} tone="success" /> },
                { key: 'perms', header: 'Assigned Permissions', align: 'right', render: (u) => <span className="font-mono text-xs">{u.permissions.length}</span> },
              ]}
            />
          )}

          {path === '/hr/clients' && <ClientRequirementsModule portal="hr" section="overview" />}
          {path === '/hr/clients/accounts' && <ClientRequirementsModule portal="hr" section="accounts" />}
          {path === '/hr/clients/requirements' && <ClientRequirementsModule portal="hr" section="requirements" />}
          {path === '/hr/clients/allocations' && <ClientRequirementsModule portal="hr" section="allocations" />}

          {path === '/hr/bench' && <BenchManagementModule portal="hr" section="overview" />}
          {path === '/hr/bench/employees' && <BenchManagementModule portal="hr" section="employees" />}
          {path === '/hr/bench/skills' && <BenchManagementModule portal="hr" section="skills" />}
          {path === '/hr/bench/utilization' && <BenchManagementModule portal="hr" section="utilization" />}

          {path === '/hr/acquisition' && <CandidateAcquisitionModule portal="hr" section="overview" />}
          {path === '/hr/acquisition/candidates' && <CandidateAcquisitionModule portal="hr" section="candidates" />}
          {path === '/hr/acquisition/sources' && <CandidateAcquisitionModule portal="hr" section="sources" />}
          {path === '/hr/acquisition/linkedin' && <CandidateAcquisitionModule portal="hr" section="candidates" sourceFilterPreset="LinkedIn" />}
          {path === '/hr/acquisition/indeed' && <CandidateAcquisitionModule portal="hr" section="candidates" sourceFilterPreset="Indeed" />}
          {path === '/hr/acquisition/naukri' && <CandidateAcquisitionModule portal="hr" section="candidates" sourceFilterPreset="Naukri" />}
          {path === '/hr/acquisition/direct' && <CandidateAcquisitionModule portal="hr" section="candidates" sourceFilterPreset="Direct HR" />}
          {path === '/hr/acquisition/referrals' && <CandidateAcquisitionModule portal="hr" section="referrals" />}
          {path === '/hr/acquisition/bulk-import' && <CandidateAcquisitionModule portal="hr" section="bulk-import" />}

          {path === '/hr/ai-recruitment/matching' && <CandidateAcquisitionModule portal="hr" section="ai-matching" />}
          {path === '/hr/ai-recruitment/compare' && <CandidateAcquisitionModule portal="hr" section="ai-matching" />}
          {path === '/hr/ai-recruitment/analytics' && <CandidateAcquisitionModule portal="hr" section="analytics" />}

          {path === '/hr/placement/submissions' && <CandidateAcquisitionModule portal="hr" section="submissions" />}
          {path === '/hr/placement/interviews' && <CandidateAcquisitionModule portal="hr" section="interviews" />}
          {path === '/hr/placement/onboarding' && <CandidateAcquisitionModule portal="hr" section="onboarding" />}
          {path === '/hr/placement/conversions' && <CandidateAcquisitionModule portal="hr" section="conversions" />}

          {path === '/hr/eligibility' && <GlobalEligibilityModule initialTab="visa" />}
          {path === '/hr/eligibility/policies' && <GlobalEligibilityModule initialTab="policies" />}
          {path === '/hr/eligibility/extractor' && <GlobalEligibilityModule initialTab="extractor" />}
          {path === '/hr/eligibility/audit' && <GlobalEligibilityModule initialTab="audit" />}
          {path === '/hr/interview-intelligence' && <HrInterviewIntelligenceCenter />}
          {path === '/hr/scorecards' && <MultiInterviewerScorecardModule />}
          {path === '/hr/vendors' && <VendorManagementModule />}
          {path === '/hr/workforce' && <WorkforceIntelligenceModule />}
          {path === '/hr/orchestrator' && <AgentOrchestrationCenter />}
        </>
      )}
      <BulkCsvImportModal
        open={bulkCsvOpen}
        onClose={() => setBulkCsvOpen(false)}
        onCommitted={loadAll}
      />
    </PortalShell>
  );
};
