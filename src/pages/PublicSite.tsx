import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Briefcase,
  Calendar,
  Check,
  FileSearch,
  GitBranch,
  Mail,
  Menu,
  Scale,
  ShieldCheck,
  Target,
  TrendingUp,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { NakshataraLogo } from '../components/NakshataraLogo';
import { HeroIllustration } from '../components/HeroIllustration';
import { ThemeToggle } from '../components/ThemeToggle';
import { useTheme } from '../context/ThemeContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../components/ToastProvider';

const NAV_LINKS = [
  { label: 'Features', path: '/features' },
  { label: 'Solutions', path: '/solutions' },
  { label: 'How It Works', path: '/how-it-works' },
  { label: 'Pricing', path: '/pricing' },
  { label: 'About', path: '/about' },
];

const CAPABILITY_STRIP = [
  { icon: Bot, label: 'AI Resume Screening' },
  { icon: Target, label: 'Smart Skill Matching' },
  { icon: TrendingUp, label: 'Candidate Ranking' },
  { icon: Calendar, label: 'Interview Scheduling' },
  { icon: Mail, label: 'Email Notifications' },
  { icon: BarChart3, label: 'Real-time Analytics' },
  { icon: ShieldCheck, label: 'Secure & Scalable' },
];

const AGENT_ECOSYSTEM = [
  { name: '01. Job Description Agent', desc: 'Drafts neutral specifications, suggests skills, flags missing data, and generates structured interview guides.' },
  { name: '02. Authorised Sourcing', desc: 'Imports permitted candidate profiles, tracks channel provenance, and detects duplicate records.' },
  { name: '03. Resume Parsing', desc: 'Extracts education, skills, and work history from PDF/DOCX while displaying source evidence lines.' },
  { name: '04. Eligibility Verification', desc: 'Checks mandatory criteria and routes ambiguous extractions to manual HR review—never auto-rejecting.' },
  { name: '05. Deterministic Matching', desc: 'Scores candidates strictly on HR-weighted rules while excluding protected demographic attributes.' },
  { name: '06. AI Screening', desc: 'Summarises skill coverage and surfaces recommendations while keeping shortlisting under HR control.' },
  { name: '07. Interview Scheduling', desc: 'Coordinates multi-round slots, panel assignments, and calendar confirmations.' },
  { name: '08. Communication Agent', desc: 'Drafts candidate-safe stage notifications with complete email audit history.' },
  { name: '09. Analytics Agent', desc: 'Aggregates hiring velocity, conversion funnels, and source channel performance.' },
  { name: '10. Candidate Career Assistant', desc: 'Provides personal skill-gap guidance scoped solely to the authenticated candidate and public roles.' },
];

const DEMO_WORKFLOW_STEPS = [
  { id: 'job', label: 'Job Created', detail: 'HR enters title, department, experience, and skills. The AI Job Description Agent proposes evaluation criteria and flags missing details prior to policy-gated approval.' },
  { id: 'parse', label: 'Resume Parsed', detail: 'PDF and DOCX uploads are extracted into structured records with side-by-side source snippets. Uncertain scans route straight to manual HR review.' },
  { id: 'match', label: 'Rule-Based Match', detail: 'Weighted HR rules compute transparent scores with protected characteristics mathematically excluded. Gemini summarizes existing evidence without altering numbers.' },
  { id: 'hire', label: 'Human Decision & Hire', detail: 'HR approves shortlists, schedules interviews, assigns assessments, triggers dual-approval offers, and tracks every stage transition in an immutable audit log.' },
];

export const PublicSite: React.FC = () => {
  const { path, navigate } = useRouter();
  const { resolvedTheme } = useTheme();
  const { notify } = useToast();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [activeDemoStep, setActiveDemoStep] = useState(DEMO_WORKFLOW_STEPS[0].id);
  const [contact, setContact] = useState({ name: '', email: '', company: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [contactSent, setContactSent] = useState(false);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contact),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');
      setContactSent(true);
      setContact({ name: '', email: '', company: '', message: '' });
      notify('Inquiry sent', 'success', 'Our enterprise team will contact you shortly.');
    } catch (err) {
      notify('Unable to submit', 'error', (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F8FB] text-[#0C232B] ambient-grid flex flex-col">
      {/* Clean crisp white 3-zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#DCE7EE] bg-white/95 backdrop-blur-md">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button type="button" onClick={() => navigate('/')} className="whitespace-nowrap shrink-0">
            <NakshataraLogo size={28} variant={resolvedTheme === 'dark' ? 'dark' : 'light'} />
          </button>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6 text-sm font-medium text-[#526872]">
            {NAV_LINKS.map((link) => (
              <button
                key={link.path}
                type="button"
                onClick={() => navigate(link.path)}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#063B47] hover:underline underline-offset-8 ${
                  path === link.path ? 'text-[#063B47] font-semibold underline decoration-[#2BB673] decoration-2' : ''
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle variant="labeled" />
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#063B47] hover:bg-[#0D6472] text-white transition-colors whitespace-nowrap shrink-0"
            >
              Get Started
            </button>
            <button
              type="button"
              onClick={() => setMobileMenu((v) => !v)}
              aria-label="Toggle mobile menu"
              className="md:hidden p-2 rounded-lg text-[#063B47] hover:bg-[#E7F3F8]"
            >
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
        {mobileMenu && (
          <div className="md:hidden border-t border-[#DCE7EE] bg-white px-4 py-3 flex flex-col gap-1">
            {NAV_LINKS.map((link) => (
              <button
                key={link.path}
                type="button"
                onClick={() => {
                  navigate(link.path);
                  setMobileMenu(false);
                }}
                className="text-left px-3 py-2 rounded-lg text-sm text-[#526872] hover:text-[#063B47] hover:bg-[#F3F8FB]"
              >
                {link.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                navigate('/contact');
                setMobileMenu(false);
              }}
              className="text-left px-3 py-2 rounded-lg text-sm text-[#526872] hover:text-[#063B47] hover:bg-[#F3F8FB]"
            >
              Contact
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {path === '/' && (
          <>
            {/* Hero matching Panel 1 of NISI theme */}
            <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-12 lg:pt-16 lg:pb-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center">
                  <p className="text-xs font-semibold text-[#0D6472] tracking-wide mb-3">
                    Nakshatra IT Solutions India Pvt. Ltd. · Enterprise Agentic Recruitment
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[#063B47]">
                    Build the Future of Hiring with <span className="text-[#2BB673]">NISI</span>
                  </h1>
                  <p className="text-base sm:text-lg text-[#526872] mt-5 leading-relaxed max-w-xl">
                    AI-Powered Recruitment Automation for a Smarter Workplace. Unify job creation, evidence-backed resume parsing, deterministic matching, and three isolated portals—Admin, HR, and Candidate.
                  </p>
                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => navigate('/login')}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold bg-[#063B47] hover:bg-[#0D6472] text-white transition-colors whitespace-nowrap"
                    >
                      Get Started
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/how-it-works')}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold text-[#063B47] bg-white border border-[#CFE2EC] hover:border-[#0D6472] transition-colors whitespace-nowrap"
                    >
                      Learn More
                    </button>
                  </div>
                </div>
                <div className="lg:col-span-6 flex">
                  <HeroIllustration />
                </div>
              </div>
            </section>

            {/* Signature Deep Petrol Teal Capability Strip from top of reference image */}
            <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pb-12">
              <div
                className="rounded-2xl px-4 py-6 sm:px-8 border border-[#0D6472]/30 shadow-lg"
                style={{ background: 'linear-gradient(135deg, #063B47 0%, #0A5262 60%, #063B47 100%)' }}
              >
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 divide-x-0 lg:divide-x lg:divide-white/15">
                  {CAPABILITY_STRIP.map((cap) => (
                    <div key={cap.label} className="flex flex-col items-center text-center px-2 py-1">
                      <cap.icon className="w-6 h-6 text-[#F0C43C] mb-2" />
                      <span className="text-xs font-medium text-white leading-snug">{cap.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Interactive Lifecycle Demo */}
            <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
              <div className="max-w-2xl mb-8">
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#063B47]">
                  One connected hiring lifecycle
                </h2>
                <p className="text-sm sm:text-base text-[#526872] mt-2">
                  Select a stage below to explore how NISI pairs automation with mandatory human oversight and immutable audit logs.
                </p>
              </div>
              <div className="glass-panel rounded-2xl p-6 sm:p-8">
                <div className="flex flex-wrap gap-2 pb-6 border-b border-[#DCE7EE]">
                  {DEMO_WORKFLOW_STEPS.map((step, idx) => (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setActiveDemoStep(step.id)}
                      className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                        activeDemoStep === step.id
                          ? 'bg-[#063B47] text-white'
                          : 'bg-[#F3F8FB] text-[#526872] hover:text-[#063B47] border border-[#DCE7EE]'
                      }`}
                    >
                      0{idx + 1}. {step.label}
                    </button>
                  ))}
                </div>
                <div className="pt-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                  <div className="md:col-span-8">
                    <h3 className="text-xl font-bold text-[#063B47]">
                      {DEMO_WORKFLOW_STEPS.find((s) => s.id === activeDemoStep)?.label}
                    </h3>
                    <p className="text-sm sm:text-base text-[#526872] mt-2 leading-relaxed">
                      {DEMO_WORKFLOW_STEPS.find((s) => s.id === activeDemoStep)?.detail}
                    </p>
                  </div>
                  <div className="md:col-span-4 flex md:justify-end">
                    <button
                      type="button"
                      onClick={() => navigate('/login/hr')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#2BB673] hover:bg-[#239d62] text-white transition-colors whitespace-nowrap"
                    >
                      Open HR Dashboard
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Three Independent Portals */}
            <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
              <div className="max-w-2xl mb-8">
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#063B47]">
                  Three independent portals, enforced at the server
                </h2>
                <p className="text-sm sm:text-base text-[#526872] mt-2">
                  Each portal operates on its own login flow, layout, route group, and RBAC permission boundary.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="glass-panel glass-panel-hover rounded-2xl p-6 flex flex-col">
                  <ShieldCheck className="w-7 h-7 text-[#E94B3C]" />
                  <h3 className="text-lg font-bold text-[#063B47] mt-4">Admin Portal</h3>
                  <p className="text-sm text-[#526872] mt-2 leading-relaxed flex-1">
                    Organisation settings, HR account management, RBAC matrix, controlled two-approver Admin provisioning, ATS adapters, and security audit logs.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/login/admin')}
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#063B47] hover:text-[#0D6472]"
                  >
                    Login as Admin <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="glass-panel glass-panel-hover rounded-2xl p-6 flex flex-col">
                  <Briefcase className="w-7 h-7 text-[#2896E6]" />
                  <h3 className="text-lg font-bold text-[#063B47] mt-4">HR Portal</h3>
                  <p className="text-sm text-[#526872] mt-2 leading-relaxed flex-1">
                    Command center, AI job description builder, resume parsing beside evidence, deterministic matching, Kanban pipeline, interviews, offers, and workflows.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/login/hr')}
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#063B47] hover:text-[#0D6472]"
                  >
                    Login as HR <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="glass-panel glass-panel-hover rounded-2xl p-6 flex flex-col">
                  <UserCircle2 className="w-7 h-7 text-[#2BB673]" />
                  <h3 className="text-lg font-bold text-[#063B47] mt-4">Candidate Portal</h3>
                  <p className="text-sm text-[#526872] mt-2 leading-relaxed flex-1">
                    Self-service profile, resume upload, job discovery, stage tracking, interview schedule, assessments, AI career assistant, and privacy consent controls.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/login/candidate')}
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#063B47] hover:text-[#0D6472]"
                  >
                    Login as Candidate <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </section>

            {/* AI Agent Ecosystem */}
            <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
              <div className="max-w-2xl mb-8">
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#063B47]">
                  Ten configurable recruitment agents
                </h2>
                <p className="text-sm sm:text-base text-[#526872] mt-2">
                  Every agent action that modifies a record is logged with actor, timestamp, and reason, with human-review queues where policy demands.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                {AGENT_ECOSYSTEM.map((agent) => (
                  <div key={agent.name} className="glass-panel rounded-xl p-5">
                    <h3 className="text-sm font-bold text-[#063B47] leading-snug">{agent.name}</h3>
                    <p className="text-xs text-[#526872] mt-2 leading-relaxed">{agent.desc}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Demo Testimonials */}
            <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
              <div className="mb-8">
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#063B47]">
                  Enterprise adoption perspectives
                </h2>
                <p className="text-xs font-medium text-[#A67806] mt-1">
                  Illustrative demo testimonials and figures provided solely for platform demonstration.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {[
                  {
                    quote: 'Before adopting deterministic rules, recruiters spent days reconciling spreadsheets. Evidence-linked matching cut screening cycles while giving auditors every rule weight.',
                    name: 'Meera Sundaram',
                    role: 'VP People Operations · Demo Client',
                  },
                  {
                    quote: 'Requiring a second Admin approver on controlled provisioning immediately aligned with our internal governance audit without slowing down HR day-to-day hiring.',
                    name: 'Rohan Kulkarni',
                    role: 'Director of IT Security · Demo Client',
                  },
                  {
                    quote: 'Candidates stay informed on interview schedules and assessments without exposing internal evaluation notes or confidential HR workflows.',
                    name: 'Aisha Verma',
                    role: 'Head of Engineering Talent · Demo Client',
                  },
                ].map((t) => (
                  <blockquote key={t.name} className="glass-panel rounded-2xl p-6 flex flex-col justify-between">
                    <p className="text-sm text-[#0C232B] leading-relaxed">“{t.quote}”</p>
                    <footer className="mt-5 pt-4 border-t border-[#DCE7EE]">
                      <p className="text-sm font-bold text-[#063B47]">{t.name}</p>
                      <p className="text-xs text-[#526872]">{t.role}</p>
                    </footer>
                  </blockquote>
                ))}
              </div>
            </section>
          </>
        )}

        {path === '/features' && (
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
            <h1 className="font-display text-4xl font-bold text-[#063B47]">Platform Capabilities</h1>
            <p className="text-base text-[#526872] mt-3 max-w-2xl">
              Every module is wired through a typed service layer with server-side RBAC, Zod validation, and explainable decision records.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-10">
              {[
                { icon: FileSearch, title: 'Evidence-Paired Resume Parsing', text: 'PDF, DOCX, and text uploads extract structured skills, experience, education, and projects alongside verbatim source snippets.' },
                { icon: Scale, title: 'Fair Deterministic Matching', text: 'HR-defined weights and thresholds compute transparent percentages while excluding protected demographic attributes.' },
                { icon: GitBranch, title: 'Connected Lifecycle Pipeline', text: 'Switch between Kanban and Table views from sourcing to onboarding with mandatory reasons recorded on every transition.' },
                { icon: ShieldCheck, title: 'Two-Approver Admin Governance', text: 'Controlled Admin provisioning requires sign-off from a second distinct Admin. Direct Admin invites flow immediately.' },
                { icon: Users, title: 'Strict Candidate Boundary', text: 'Candidate API endpoints mathematically strip internal HR notes, evaluation scores, and cross-candidate data.' },
                { icon: BarChart3, title: 'Executive Intelligence & Exports', text: 'Live funnel, hiring trends, source breakdown, and formula-safe CSV exports built for audit readiness.' },
              ].map((item) => (
                <div key={item.title} className="glass-panel rounded-2xl p-6">
                  <item.icon className="w-6 h-6 text-[#0D6472]" />
                  <h2 className="text-lg font-bold text-[#063B47] mt-4">{item.title}</h2>
                  <p className="text-sm text-[#526872] mt-2 leading-relaxed">{item.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {path === '/solutions' && (
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
            <h1 className="font-display text-4xl font-bold text-[#063B47]">Enterprise Solutions</h1>
            <p className="text-base text-[#526872] mt-3 max-w-2xl">
              Purpose-built for regulated industries, high-growth engineering organisations, and multi-office talent acquisition teams.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-10">
              {[
                { title: 'High-Volume Technical Hiring', text: 'Standardise engineering rubrics, automate interview coordination, and keep hiring managers aligned with structured evidence.' },
                { title: 'Audit & Compliance Teams', text: 'Demonstrate fair deterministic matching, dual-approval administrative provisioning, and complete immutable audit trails.' },
                { title: 'Campus & Referral Drives', text: 'Track source provenance, prevent duplicate entries across drives, and give candidates transparent real-time stage updates.' },
              ].map((sol) => (
                <div key={sol.title} className="glass-panel rounded-2xl p-6">
                  <h2 className="text-lg font-bold text-[#063B47]">{sol.title}</h2>
                  <p className="text-sm text-[#526872] mt-3 leading-relaxed">{sol.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {path === '/how-it-works' && (
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
            <h1 className="font-display text-4xl font-bold text-[#063B47]">How It Works</h1>
            <p className="text-base text-[#526872] mt-3 max-w-2xl">
              A transparent, reversible recruitment workflow where AI handles structure and drafting while humans own every hiring decision.
            </p>
            <div className="mt-10 space-y-4">
              {DEMO_WORKFLOW_STEPS.map((step, i) => (
                <div key={step.id} className="glass-panel rounded-2xl p-6 flex flex-col sm:flex-row gap-4 sm:items-start">
                  <span className="font-mono text-sm font-bold text-[#2BB673] shrink-0">0{i + 1}</span>
                  <div>
                    <h2 className="text-lg font-bold text-[#063B47]">{step.label}</h2>
                    <p className="text-sm text-[#526872] mt-1.5 leading-relaxed">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {path === '/pricing' && (
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
            <h1 className="font-display text-4xl font-bold text-[#063B47]">Transparent Plans</h1>
            <p className="text-xs font-medium text-[#A67806] mt-2">Indicative demo pricing figures for evaluation purposes.</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-10">
              {[
                { name: 'For early-stage teams', tier: 'Starter', price: '₹24,000 / mo', limits: ['Up to 10 HR seats', '25 active jobs', 'Deterministic matching engine', 'Standard audit history (90 days)'] },
                { name: 'For scaling operations', tier: 'Growth', price: '₹68,000 / mo', limits: ['Up to 35 HR seats', '120 active jobs', 'All 10 AI agents + workflows', 'ATS webhook adapter sync', '365-day audit retention'] },
                { name: 'For regulated enterprises', tier: 'Enterprise', price: 'Custom', limits: ['Unlimited HR seats & jobs', 'Two-approver Admin provisioning', 'Custom PostgreSQL & SSO IdP', 'Dedicated data retention policies'] },
              ].map((plan, idx) => (
                <div
                  key={plan.tier}
                  className={`glass-panel rounded-2xl p-7 flex flex-col ${idx === 1 ? 'border-2 border-[#063B47]' : ''}`}
                >
                  <p className="text-xs text-[#0D6472] font-semibold">{plan.name}</p>
                  <h2 className="text-2xl font-bold text-[#063B47] mt-1">{plan.tier}</h2>
                  <p className="font-mono text-2xl font-bold text-[#063B47] mt-4 tabular-nums">{plan.price}</p>
                  <ul className="mt-6 space-y-2.5 text-sm text-[#526872] flex-1">
                    {plan.limits.map((l) => (
                      <li key={l} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#2BB673] mt-0.5 shrink-0" />
                        <span>{l}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => navigate('/contact')}
                    className={`mt-7 w-full py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                      idx === 1
                        ? 'bg-[#063B47] hover:bg-[#0D6472] text-white'
                        : 'border border-[#DCE7EE] bg-[#F3F8FB] hover:bg-[#E7F3F8] text-[#063B47]'
                    }`}
                  >
                    Request Consultation
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {path === '/about' && (
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
            <h1 className="font-display text-4xl font-bold text-[#063B47]">About NISI · NAKSHATARA AI</h1>
            <p className="text-base text-[#526872] mt-4 max-w-3xl leading-relaxed">
              Engineered by <strong className="text-[#063B47]">Nakshatra IT Solutions India Pvt. Ltd.</strong>, NISI brings explainable, auditable, human-first recruitment intelligence across every stage of hiring.
            </p>
            <div className="glass-panel rounded-2xl p-5 sm:p-8 mt-10">
              <div className="mb-4">
                <h2 className="text-lg font-bold text-[#063B47]">Platform Architecture Blueprint</h2>
                <p className="text-xs text-[#526872] mt-1">Reference architecture covering Landing, Auth, HR Dashboard, Jobs, Candidate Portal, Resume Upload, Screening, Scheduling, Analytics, AI Assistant, and Agent Logs.</p>
              </div>
              <div className="rounded-xl overflow-hidden border border-[#DCE7EE] bg-white">
                <img
                  src="/assets/aistudio/ChatGPT_Image_Dec_23__2026__10_07_32_AM_7fd91f5a.png"
                  alt="NISI AI Recruitment Automation Platform module blueprint diagram"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto object-cover"
                />
              </div>
            </div>
          </section>
        )}

        {path === '/contact' && (
          <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
            <div className="max-w-xl mx-auto">
              <h1 className="font-display text-3xl font-bold text-[#063B47]">Contact Enterprise Team</h1>
              <p className="text-sm text-[#526872] mt-2">
                Ask about PostgreSQL deployment, identity provider SSO, or custom ATS connector integration.
              </p>
              <form onSubmit={handleContactSubmit} className="glass-panel rounded-2xl p-6 sm:p-8 mt-8 space-y-5">
                {contactSent && (
                  <div className="rounded-lg bg-[#2BB673]/12 border border-[#2BB673]/30 p-3.5 text-sm text-[#1D8F59]">
                    Thank you. Your inquiry has been logged by Nakshatra IT Solutions India Pvt. Ltd.
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-[#063B47] mb-1.5">Full Name</label>
                  <input
                    required
                    value={contact.name}
                    onChange={(e) => setContact({ ...contact, name: e.target.value })}
                    className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2.5 text-sm text-[#0C232B] focus:bg-white focus:border-[#0D6472]"
                    placeholder="Ananya Krishnan"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#063B47] mb-1.5">Work Email</label>
                  <input
                    type="email"
                    required
                    value={contact.email}
                    onChange={(e) => setContact({ ...contact, email: e.target.value })}
                    className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2.5 text-sm text-[#0C232B] focus:bg-white focus:border-[#0D6472]"
                    placeholder="ananya@company.com"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#063B47] mb-1.5">Organisation</label>
                  <input
                    required
                    value={contact.company}
                    onChange={(e) => setContact({ ...contact, company: e.target.value })}
                    className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2.5 text-sm text-[#0C232B] focus:bg-white focus:border-[#0D6472]"
                    placeholder="Acme Technologies"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#063B47] mb-1.5">Message</label>
                  <textarea
                    required
                    minLength={10}
                    rows={4}
                    value={contact.message}
                    onChange={(e) => setContact({ ...contact, message: e.target.value })}
                    className="w-full rounded-lg bg-[#F3F8FB] border border-[#DCE7EE] px-3.5 py-2.5 text-sm text-[#0C232B] focus:bg-white focus:border-[#0D6472]"
                    placeholder="Describe your hiring volume, ATS backend, or governance requirements..."
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#063B47] hover:bg-[#0D6472] disabled:opacity-50 text-white transition-colors"
                >
                  {submitting ? 'Submitting...' : 'Submit Inquiry'}
                </button>
              </form>
            </div>
          </section>
        )}
      </main>

      {/* Deep Petrol Teal Footer Banner with signature Warm Gold CTA button */}
      <footer className="bg-[#063B47] text-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 border-b border-white/12">
          <div>
            <p className="font-display text-xl font-bold text-white">
              Your Complete AI-Powered Recruitment Solution for a Smarter Tomorrow
            </p>
            <p className="text-xs text-white/75 mt-1">
              Automate · Analyze · Hire — Nakshatra IT Solutions India Pvt. Ltd.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-sm font-bold bg-[#F0C43C] hover:bg-[#e5b62b] text-[#063B47] transition-colors whitespace-nowrap shrink-0"
          >
            Hire Smarter. Grow Faster.
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <NakshataraLogo size={24} variant="dark" showSubline />
          <div className="flex flex-wrap gap-5 text-xs text-white/75">
            {NAV_LINKS.map((l) => (
              <button key={l.path} type="button" onClick={() => navigate(l.path)} className="hover:text-white">
                {l.label}
              </button>
            ))}
            <button type="button" onClick={() => navigate('/contact')} className="hover:text-white">
              Contact
            </button>
            <button type="button" onClick={() => navigate('/login')} className="hover:text-white">
              Portals
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
