import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, X } from 'lucide-react';
import { NakshataraLogo } from '../components/NakshataraLogo';
import { ThemeToggle } from '../components/ThemeToggle';
import { useRouter } from '../context/RouterContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ToastProvider';
import type { PortalType, PublicUser } from '../../shared/types.ts';

/** Entry route `/login` renders the unified full-bleed split-screen sign-in defaulting to HR & Team. */
export const LoginSelectionPage: React.FC = () => {
  return <PortalLoginPage portal="hr" />;
};

interface PortalLoginProps {
  portal: PortalType;
}

const PORTAL_META: Record<
  PortalType,
  {
    heading: string;
    subtitle: string;
    emailPlaceholder: string;
    dotColor: string;
    panelHeadline: string;
    panelSub: string;
    demoEmails: { label: string; email: string }[];
  }
> = {
  hr: {
    heading: 'HR & Team',
    subtitle: 'Sign in with your work email ID',
    emailPlaceholder: 'Work Email Address',
    dotColor: '#0095D9',
    panelHeadline: 'Recruitment Automation\n& Talent Intelligence',
    panelSub: 'Secure work email sign-in for recruiters, hiring managers, and admins.',
    demoEmails: [
      { label: 'HR Director', email: 'hr@nakshatara.ai' },
      { label: 'Recruiter', email: 'recruiter@nakshatara.ai' },
    ],
  },
  admin: {
    heading: 'Admin Console',
    subtitle: 'Controlled access with work email ID',
    emailPlaceholder: 'Admin Work Email Address',
    dotColor: '#E02D30',
    panelHeadline: 'Recruitment Automation\n& Talent Intelligence',
    panelSub: 'Secure work email sign-in for recruiters, hiring managers, and admins.',
    demoEmails: [
      { label: 'Primary Admin', email: 'admin@nakshatara.ai' },
      { label: 'Second Approver', email: 'admin2@nakshatara.ai' },
    ],
  },
  candidate: {
    heading: 'Candidate',
    subtitle: 'Access your applications, interviews, and offers',
    emailPlaceholder: 'Email Address',
    dotColor: '#39B54A',
    panelHeadline: 'Find Your Next Role\nWith Intelligence',
    panelSub: 'Upload your resume, track every application stage, and manage your career profile privately.',
    demoEmails: [{ label: 'Demo Candidate', email: 'candidate@nakshatara.ai' }],
  },
};

export const PortalLoginPage: React.FC<PortalLoginProps> = ({ portal }) => {
  const { navigate } = useRouter();
  const { setSession } = useAuth();
  const { notify } = useToast();
  const meta = PORTAL_META[portal];

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset' | 'otp'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Reset form mode when switching portals so Admin/HR never show registration state
  useEffect(() => {
    setMode('login');
    setError('');
    setInfoMsg('');
  }, [portal]);

  const isTeamGroup = portal === 'hr' || portal === 'admin';

  const pwChecks = {
    len: (mode === 'reset' ? newPassword : password).length >= 10,
    upper: /[A-Z]/.test(mode === 'reset' ? newPassword : password),
    num: /\d/.test(mode === 'reset' ? newPassword : password),
    spec: /[^A-Za-z0-9]/.test(mode === 'reset' ? newPassword : password),
  };

  const routeAfterAuth = (user: PublicUser) => {
    if (user.portal === 'admin') navigate('/admin');
    else if (user.portal === 'hr') navigate('/hr');
    else navigate('/candidate');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, portal, rememberMe }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');
      if (data.requiresTwoFactor) {
        setChallengeId(data.challengeId);
        setInfoMsg(data.previewOtp ? `Demo preview OTP: ${data.previewOtp}` : data.message);
        setMode('otp');
        return;
      }
      setSession(data.token, data.user, data.expiresAt);
      notify(`Signed in to ${portal.toUpperCase()} portal`, 'success', `Welcome back, ${data.user.name}.`);
      routeAfterAuth(data.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, code: otpCode, rememberMe }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid verification code');
      setSession(data.token, data.user, data.expiresAt);
      notify('2FA verified', 'success');
      routeAfterAuth(data.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      setSession(data.token, data.user, data.expiresAt);
      notify('Candidate account created', 'success');
      navigate('/candidate');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, portal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      setInfoMsg(
        data.previewResetToken
          ? `Reset token issued for demo preview: ${data.previewResetToken}`
          : data.message
      );
      if (data.previewResetToken) setResetToken(data.previewResetToken);
      setMode('reset');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reset failed');
      notify('Password updated', 'success', 'Sign in with your new password.');
      setMode('login');
      setInfoMsg('Password updated successfully.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col md:flex-row bg-[#F4F8FA] overflow-x-hidden">
      {/* Left Deep Petrol-Navy Brand Panel */}
      <aside className="relative md:w-[46%] lg:w-[46%] bg-[#072D3C] text-white flex flex-col justify-between px-8 py-10 sm:px-12 lg:px-16 lg:py-12 overflow-hidden shrink-0">
        {/* Ambient overlapping rings watermark */}
        <svg
          viewBox="0 0 380 300"
          className="pointer-events-none select-none absolute -bottom-16 -right-8 w-[340px] sm:w-[400px] opacity-[0.18]"
          aria-hidden="true"
        >
          <circle cx="110" cy="145" r="78" fill="none" stroke="#E02D30" strokeWidth="18" />
          <circle cx="215" cy="135" r="72" fill="none" stroke="#0095D9" strokeWidth="18" />
          <circle cx="165" cy="220" r="72" fill="none" stroke="#39B54A" strokeWidth="18" />
          <circle cx="265" cy="215" r="74" fill="none" stroke="#F5C018" strokeWidth="18" />
        </svg>

        {/* Spacer for balanced vertical center on desktop */}
        <div className="hidden md:block h-6" />

        {/* Centered Brand Lockup */}
        <div className="relative z-10 max-w-md py-6 md:py-0">
          <div className="flex flex-col items-start">
            <button type="button" onClick={() => navigate('/')} className="text-left focus:outline-none">
              <NakshataraLogo size={54} variant="dark" styleVariant="filled" />
              <div className="mt-2.5 text-center w-[200px]">
                <p className="text-[11px] font-bold tracking-[0.09em] text-white leading-tight uppercase">
                  NAKSHATRA IT SOLUTIONS
                </p>
                <p className="text-[10.5px] font-semibold tracking-[0.12em] text-white/90 leading-tight uppercase mt-0.5">
                  INDIA PVT. LTD
                </p>
              </div>
            </button>

            {/* 4-segment horizontal accent divider */}
            <div className="grid grid-cols-4 h-[3px] w-72 max-w-full rounded-full overflow-hidden mt-7 mb-8">
              <span className="bg-[#E02D30]" />
              <span className="bg-[#0095D9]" />
              <span className="bg-[#39B54A]" />
              <span className="bg-[#F5C018]" />
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-[1.18] tracking-tight whitespace-pre-line">
              {meta.panelHeadline}
            </h1>
            <p className="text-sm sm:text-[15px] text-[#B8CED8] mt-4 leading-relaxed max-w-sm">
              {meta.panelSub}
            </p>
          </div>
        </div>

        <p className="relative z-10 text-xs text-[#9BB4C0] pt-6">
          © 2026 Nakshatra IT Solutions India Pvt. Ltd.
        </p>
      </aside>

      {/* Center Vertical 4-Color Accent Divider */}
      <div className="hidden md:flex md:flex-col w-1.5 shrink-0" aria-hidden="true">
        <span className="flex-1 bg-[#E02D30]" />
        <span className="flex-1 bg-[#0095D9]" />
        <span className="flex-1 bg-[#39B54A]" />
        <span className="flex-1 bg-[#F5C018]" />
      </div>
      {/* Mobile horizontal divider equivalent */}
      <div className="flex md:hidden h-1.5 w-full shrink-0" aria-hidden="true">
        <span className="flex-1 bg-[#E02D30]" />
        <span className="flex-1 bg-[#0095D9]" />
        <span className="flex-1 bg-[#39B54A]" />
        <span className="flex-1 bg-[#F5C018]" />
      </div>

      {/* Right Light Auth Canvas */}
      <main className="relative flex-1 flex flex-col justify-between bg-[#F4F8FA] overflow-hidden">
        {/* Subtle ambient circular watermark rings */}
        <svg
          viewBox="0 0 600 600"
          className="pointer-events-none select-none absolute -top-24 -left-20 w-[440px] opacity-[0.035]"
          aria-hidden="true"
        >
          <circle cx="240" cy="240" r="180" fill="none" stroke="#063B47" strokeWidth="26" />
          <circle cx="240" cy="240" r="120" fill="none" stroke="#0095D9" strokeWidth="20" />
        </svg>
        <svg
          viewBox="0 0 400 400"
          className="pointer-events-none select-none absolute -bottom-24 -right-12 w-[360px] opacity-[0.07]"
          aria-hidden="true"
        >
          <circle cx="220" cy="220" r="130" fill="none" stroke="#39B54A" strokeWidth="32" />
        </svg>

        {/* Top Bar with Close Circle */}
        <div className="relative z-10 px-6 pt-5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="Back to home"
            className="w-10 h-10 rounded-full bg-[#525B60] hover:bg-[#072D3C] text-white flex items-center justify-center transition-colors shadow-sm"
          >
            <X className="w-4.5 h-4.5" />
          </button>
          <ThemeToggle variant="labeled" />
        </div>

        {/* Center Auth Module */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-8">
          <div className="w-full max-w-[440px]">
            {/* Top Segmented Toggle: HR & Team | Candidate */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#E4EDF2] border border-[#D4E1E8] mb-7">
              <button
                type="button"
                onClick={() => navigate(isTeamGroup ? `/login/${portal}` : '/login/hr')}
                className={`py-2.5 rounded-lg text-sm font-semibold transition-all ${
                  isTeamGroup
                    ? 'bg-[#072D3C] text-white shadow-sm'
                    : 'text-[#314852] hover:text-[#072D3C]'
                }`}
              >
                HR &amp; Team
              </button>
              <button
                type="button"
                onClick={() => navigate('/login/candidate')}
                className={`py-2.5 rounded-lg text-sm font-semibold transition-all ${
                  portal === 'candidate'
                    ? 'bg-[#072D3C] text-white shadow-sm'
                    : 'text-[#314852] hover:text-[#072D3C]'
                }`}
              >
                Candidate
              </button>
            </div>

            {/* Section Title + Indicator Dot */}
            <div className="flex items-start justify-between gap-3 mb-4 px-0.5">
              <div>
                <h2 className="font-display text-[22px] font-bold text-[#072D3C] leading-tight">
                  {meta.heading}
                </h2>
                <p className="text-[13px] text-[#5B727D] mt-0.5">{meta.subtitle}</p>
              </div>
              <div className="flex items-center gap-3 pt-2">
                {isTeamGroup && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => navigate('/login/hr')}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        portal === 'hr'
                          ? 'text-[#072D3C] bg-white border border-[#D4E1E8]'
                          : 'text-[#6A808A] hover:text-[#072D3C]'
                      }`}
                    >
                      HR
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/login/admin')}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        portal === 'admin'
                          ? 'text-[#072D3C] bg-white border border-[#D4E1E8]'
                          : 'text-[#6A808A] hover:text-[#072D3C]'
                      }`}
                    >
                      Admin
                    </button>
                  </div>
                )}
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: meta.dotColor }}
                  aria-hidden="true"
                />
              </div>
            </div>

            {/* Elevated Pure White Card */}
            <div className="bg-white rounded-2xl border border-[#E2EBF0] shadow-[0_14px_38px_rgba(7,45,60,0.08)] p-7 sm:p-8">
              {/* Card Header Tabs */}
              {mode === 'login' || mode === 'register' ? (
                <div className="flex items-center justify-center gap-8 mb-7">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                    }}
                    className={`relative pb-2.5 text-[16px] font-bold transition-colors ${
                      mode === 'login' ? 'text-[#072D3C]' : 'text-[#7B8F99] hover:text-[#072D3C]'
                    }`}
                  >
                    Login
                    {mode === 'login' && (
                      <span
                        className="absolute left-1/2 -translate-x-1/2 bottom-0 h-[3px] w-9 rounded-full"
                        style={{ backgroundColor: meta.dotColor }}
                      />
                    )}
                  </button>
                  {portal === 'candidate' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError('');
                      }}
                      className={`relative pb-2.5 text-[16px] font-bold transition-colors ${
                        mode === 'register' ? 'text-[#072D3C]' : 'text-[#7B8F99] hover:text-[#072D3C]'
                      }`}
                    >
                      Sign Up
                      {mode === 'register' && (
                        <span
                          className="absolute left-1/2 -translate-x-1/2 bottom-0 h-[3px] w-9 rounded-full"
                          style={{ backgroundColor: meta.dotColor }}
                        />
                      )}
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-center mb-6">
                  <h3 className="text-[16px] font-bold text-[#072D3C]">
                    {mode === 'otp'
                      ? 'Two-Factor Verification'
                      : mode === 'forgot'
                        ? 'Reset Password'
                        : 'Set New Password'}
                  </h3>
                </div>
              )}

              {error && (
                <div role="alert" className="mb-4 rounded-xl bg-[#E02D30]/8 border border-[#E02D30]/25 px-3.5 py-2.5 text-xs text-[#C62828]">
                  {error}
                </div>
              )}
              {infoMsg && (
                <div className="mb-4 rounded-xl bg-[#E7F3F8] border border-[#0095D9]/25 px-3.5 py-2.5 text-xs text-[#072D3C] break-all">
                  {infoMsg}
                </div>
              )}

              {mode === 'login' && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={meta.emailPlaceholder}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3.5 text-sm text-[#072D3C] placeholder:text-[#788D97] focus:bg-white focus:border-[#0095D9] focus:ring-2 focus:ring-[#0095D9]/15 outline-none transition-all"
                  />

                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3.5 pr-11 text-sm text-[#072D3C] placeholder:text-[#788D97] focus:bg-white focus:border-[#0095D9] focus:ring-2 focus:ring-[#0095D9]/15 outline-none transition-all"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6B7F89] hover:text-[#072D3C] transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1 pb-1 text-[13px]">
                    <label className="inline-flex items-center gap-2 text-[#1D3944] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-[#CBD7DF] accent-[#0095D9] cursor-pointer"
                      />
                      Remember me
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="text-[#1D3944] font-medium hover:text-[#0095D9] transition-colors"
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-xl text-[15px] font-bold text-white bg-gradient-to-b from-[#0D4356] to-[#062C3B] hover:from-[#105168] hover:to-[#08384A] shadow-[0_6px_16px_rgba(7,45,60,0.22)] disabled:opacity-55 transition-all"
                  >
                    {loading ? 'Signing in...' : 'Login'}
                  </button>
                </form>
              )}

              {mode === 'otp' && (
                <form onSubmit={handleOtp} className="space-y-4">
                  <p className="text-xs text-[#5B727D] text-center">
                    Enter the 6-digit verification code sent to your account.
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="w-full text-center font-mono text-xl tracking-[0.4em] rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
                    placeholder="000000"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-gradient-to-b from-[#0D4356] to-[#062C3B]"
                  >
                    {loading ? 'Verifying...' : 'Verify OTP & Sign In'}
                  </button>
                </form>
              )}

              {mode === 'register' && portal === 'candidate' && (
                <form onSubmit={handleRegisterCandidate} className="space-y-3.5">
                  <input
                    required
                    placeholder="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-sm text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Email Address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-sm text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
                  />
                  <input
                    placeholder="Phone (optional)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-sm text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
                  />
                  <input
                    type="password"
                    required
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-sm text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
                  />
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-[#5B727D] px-0.5">
                    <span className={pwChecks.len ? 'text-[#1D8F59] font-medium' : ''}>
                      <CheckCircle2 className="w-3 h-3 inline mr-1" />10+ chars
                    </span>
                    <span className={pwChecks.upper ? 'text-[#1D8F59] font-medium' : ''}>
                      <CheckCircle2 className="w-3 h-3 inline mr-1" />Uppercase
                    </span>
                    <span className={pwChecks.num ? 'text-[#1D8F59] font-medium' : ''}>
                      <CheckCircle2 className="w-3 h-3 inline mr-1" />Number
                    </span>
                    <span className={pwChecks.spec ? 'text-[#1D8F59] font-medium' : ''}>
                      <CheckCircle2 className="w-3 h-3 inline mr-1" />Special char
                    </span>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-gradient-to-b from-[#39B54A] to-[#26933A] hover:from-[#33A342] hover:to-[#207F31] shadow-sm transition-all"
                  >
                    {loading ? 'Creating Account...' : 'Create Candidate Account'}
                  </button>
                </form>
              )}

              {mode === 'forgot' && (
                <form onSubmit={handleForgot} className="space-y-4">
                  <p className="text-xs text-[#5B727D] text-center">
                    Enter your account email to receive a password reset token.
                  </p>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-sm text-[#072D3C] focus:bg-white focus:border-[#0095D9] outline-none"
                    placeholder="you@domain.com"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl text-sm font-bold text-white bg-gradient-to-b from-[#0D4356] to-[#062C3B]"
                  >
                    {loading ? 'Sending...' : 'Send Reset Instructions'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="w-full text-xs text-[#5B727D] hover:text-[#072D3C]"
                  >
                    Back to Login
                  </button>
                </form>
              )}

              {mode === 'reset' && (
                <form onSubmit={handleReset} className="space-y-4">
                  <input
                    required
                    placeholder="Reset Token"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-xs font-mono text-[#072D3C]"
                  />
                  <input
                    type="password"
                    required
                    placeholder="New Password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-xl bg-[#F7FAFC] border border-[#DCE6EC] px-4 py-3 text-sm text-[#072D3C]"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl text-sm font-bold text-white bg-gradient-to-b from-[#0D4356] to-[#062C3B]"
                  >
                    Update Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="w-full text-xs text-[#5B727D] hover:text-[#072D3C]"
                  >
                    Back to Login
                  </button>
                </form>
              )}
            </div>

            {/* Subtle demo account fill strip below the white card */}
            {mode === 'login' && (
              <div className="mt-5 text-center space-y-1.5">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {meta.demoEmails.map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      onClick={() => {
                        setEmail(d.email);
                        setPassword('Nakshatara@2026');
                      }}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-[#DCE6EC] text-[#3B5560] hover:text-[#072D3C] transition-colors"
                    >
                      Fill {d.label}
                    </button>
                  ))}
                </div>
                {portal === 'admin' && (
                  <p className="text-[11px] text-[#6B808A]">
                    Controlled provisioning · No public Admin signup
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Footer Row matching screenshot */}
        <footer className="relative z-10 px-6 sm:px-10 py-4 border-t border-[#E4EDF2] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#5D727D]">
          <span>Hyderabad · Bengaluru · Pune</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => navigate('/privacy')} className="hover:text-[#072D3C] transition-colors">
              Privacy Notice
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => navigate('/contact')} className="hover:text-[#072D3C] transition-colors">
              Help &amp; Support
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
};
