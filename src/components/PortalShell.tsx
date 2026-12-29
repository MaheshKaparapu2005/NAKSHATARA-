import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Bell, CheckCheck, ChevronDown, ChevronRight, Command, LogOut, Menu, Moon, Plus, Search, Sun, Users, X } from 'lucide-react';
import { NakshataraLogo } from './NakshataraLogo';
import { CommandPalette, type PaletteItem } from './CommandPalette';
import { ThemeToggle } from './ThemeToggle';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useRealtime } from '../context/RealtimeContext';
import { useTheme } from '../context/ThemeContext';
import type { PortalType } from '../../shared/types.ts';

export interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  section?: string;
  children?: NavItem[];
}

interface PortalShellProps {
  portal: PortalType;
  portalTitle: string;
  navItems: NavItem[];
  pageTitle: string;
  pageSubtitle?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

export const PortalShell: React.FC<PortalShellProps> = ({
  portal,
  portalTitle,
  navItems,
  pageTitle,
  pageSubtitle,
  headerAction,
  children,
}) => {
  const { user, clearSession } = useAuth();
  const { path, navigate } = useRouter();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { presence, notifications, unreadCount, activities, markAllNotificationsRead, markNotificationRead } = useRealtime();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [presenceOpen, setPresenceOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const activeGroup = navItems.find(
      (item) => item.children && (path === item.path || item.children.some((c) => path === c.path))
    );
    if (activeGroup) {
      setExpandedGroups((prev) => (prev[activeGroup.path] ? prev : { ...prev, [activeGroup.path]: true }));
    }
  }, [path, navItems]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = async () => {
    await clearSession();
    navigate('/login');
  };

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const navEntries: PaletteItem[] = [];
    for (const item of navItems) {
      navEntries.push({
        id: `nav-${item.path}`,
        label: item.label,
        group: item.section ? `${item.section}` : `${portalTitle} Navigation`,
        subtitle: item.path,
        icon: item.icon,
        onSelect: () => navigate(item.path),
      });
      if (item.children) {
        for (const child of item.children) {
          navEntries.push({
            id: `nav-${child.path}`,
            label: `${item.label} / ${child.label}`,
            group: item.section ? `${item.section}` : `${portalTitle} Navigation`,
            subtitle: child.path,
            icon: child.icon,
            onSelect: () => navigate(child.path),
          });
        }
      }
    }
    navEntries.push({
      id: 'action-theme-toggle',
      label: resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
      group: 'Session Actions',
      subtitle: 'Toggle appearance immediately across all portals',
      icon: resolvedTheme === 'dark' ? Sun : Moon,
      onSelect: toggleTheme,
    });
    navEntries.push({
      id: 'action-signout',
      label: 'Sign Out',
      group: 'Session Actions',
      subtitle: `End current ${portalTitle} session`,
      icon: LogOut,
      onSelect: handleLogout,
    });
    return navEntries;
  }, [navItems, portalTitle, navigate, resolvedTheme, toggleTheme]);

  const quickCreateItems = useMemo(() => {
    if (portal === 'hr') {
      return [
        { label: 'New Job Requisition', subtitle: 'Open Jobs & JD Agent', path: '/hr/jobs' },
        { label: 'Add / Bulk Import Candidates', subtitle: 'CSV import with duplicate merge', path: '/hr/candidates' },
        { label: 'Panel Scorecards & Votes', subtitle: 'Independent ratings & weighted scores', path: '/hr/scorecards' },
        { label: 'Schedule Interview', subtitle: 'Sessions & .ICS invites', path: '/hr/interviews' },
        { label: 'Draft Offer Letter PDF', subtitle: 'Offer Studio & e-signature', path: '/hr/offers' },
        { label: 'Executive Funnel Digest', subtitle: 'Weekly PDF & CSV export', path: '/hr/analytics' },
      ];
    }
    if (portal === 'admin') {
      return [
        { label: 'Provision HR Account', subtitle: 'Role-scoped workspace invite', path: '/admin/hr-accounts' },
        { label: 'Panel Scorecards & Votes', subtitle: 'Independent ratings & weighted scores', path: '/admin/scorecards' },
        { label: 'Review Interview Intelligence', subtitle: 'Recordings & HR packets', path: '/admin/interview-intelligence' },
        { label: 'View Platform Analytics', subtitle: 'Org-wide hiring telemetry', path: '/admin/analytics' },
        { label: 'AI Agent Orchestrator', subtitle: 'Monitor automated workflows', path: '/admin/orchestrator' },
      ];
    }
    return [
      { label: 'Discover Open Jobs', subtitle: 'Browse & apply instantly', path: '/candidate/jobs' },
      { label: 'Resume Tailor & ATS Coach', subtitle: 'Check role keyword match', path: '/candidate/profile' },
      { label: 'Start Recorded AI Interview', subtitle: 'Warm-up, mic check & code pad', path: '/candidate/recorded-interview' },
      { label: 'Track Application Timeline', subtitle: 'Live stage history updates', path: '/candidate/applications' },
    ];
  }, [portal]);

  // Deep Petrol Teal sidebar matching Panel 3 of the NISI reference image
  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#063B47] text-white shadow-xl">
      <div className="px-5 py-5 border-b border-white/12">
        <button
          type="button"
          onClick={() => navigate(portal === 'admin' ? '/admin' : portal === 'hr' ? '/hr' : '/candidate')}
          className="text-left focus-visible:outline-none"
        >
          <NakshataraLogo size={26} variant="dark" showSubline />
        </button>
        <p className="text-xs font-semibold text-[#F0C43C] mt-3">{portalTitle}</p>
        <button
          type="button"
          onClick={() => {
            setPaletteOpen(true);
            setMobileOpen(false);
          }}
          className="mt-3 w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/16 border border-white/15 text-xs text-white/80 transition-colors"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-[#F0C43C] shrink-0" />
            <span className="truncate">Search modules…</span>
          </span>
          <kbd className="text-[10px] font-mono bg-black/20 px-1.5 py-0.5 rounded text-white/75 shrink-0">⌘K</kbd>
        </button>
      </div>

      <nav aria-label={`${portalTitle} navigation`} className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {navItems.map((item, idx) => {
          const prevSection = idx > 0 ? navItems[idx - 1].section : undefined;
          const showSectionHeader = Boolean(item.section && item.section !== prevSection);
          const Icon = item.icon;
          const hasChildren = Boolean(item.children && item.children.length > 0);
          const childActive = Boolean(item.children?.some((c) => path === c.path));
          const active = path === item.path;
          const isExpanded = Boolean(expandedGroups[item.path] || childActive || active);
          const sectionHeader = showSectionHeader ? (
            <p className="px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#8FD4DE]/80">
              {item.section}
            </p>
          ) : null;

          if (!hasChildren) {
            return (
              <React.Fragment key={item.path}>
                {sectionHeader}
                <button
                  type="button"
                  onClick={() => {
                    navigate(item.path);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0D6472] text-white shadow-sm'
                      : 'text-white/75 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F0C43C]' : 'text-white/70'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            );
          }

          return (
            <React.Fragment key={item.path}>
              {sectionHeader}
              <div className="space-y-0.5">
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => {
                  setExpandedGroups((prev) => ({ ...prev, [item.path]: !isExpanded }));
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active || childActive
                    ? 'bg-[#0D6472]/80 text-white shadow-sm'
                    : 'text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active || childActive ? 'text-[#F0C43C]' : 'text-white/70'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/60" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-white/60" />
                )}
              </button>
              {isExpanded && item.children && (
                <div className="pl-5 pr-1 py-0.5 space-y-0.5 border-l border-white/12 ml-4">
                  {item.children.map((child) => {
                    const ChildIcon = child.icon;
                    const cActive = path === child.path;
                    return (
                      <button
                        key={child.path}
                        type="button"
                        onClick={() => {
                          navigate(child.path);
                          setMobileOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          cActive
                            ? 'bg-[#0D6472] text-white shadow-sm'
                            : 'text-white/70 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <ChildIcon className={`w-3.5 h-3.5 shrink-0 ${cActive ? 'text-[#F0C43C]' : 'text-white/60'}`} />
                        <span className="truncate">{child.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            </React.Fragment>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/12">
        <div className="mb-3 space-y-1.5">
          <p className="px-1 text-[10px] font-mono uppercase tracking-[0.14em] text-white/45">Appearance</p>
          <ThemeToggle variant="segmented" />
        </div>
        <div className="mb-3 px-1">
          <p className="text-sm font-semibold text-white truncate">{user?.name}</p>
          <p className="text-xs text-white/70 truncate">{user?.title || user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-white/85 hover:text-white border border-white/20 hover:bg-white/10 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F3F8FB] text-[#0C232B] flex">
      {/* Desktop Deep Teal Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[264px] max-w-[82vw] h-full">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation menu"
            className="flex-1 bg-[#063B47]/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 border-b border-[#DCE7EE] bg-white/95 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="lg:hidden p-2 rounded-lg text-[#063B47] hover:bg-[#E7F3F8]"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <p className="text-xs text-[#526872] truncate">
              {portalTitle} <span aria-hidden="true">/</span>{' '}
              <span className="text-[#063B47] font-semibold">{pageTitle}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Role-Gated Quick Create Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setQuickCreateOpen((v) => !v);
                  setNotifOpen(false);
                  setPresenceOpen(false);
                }}
                aria-label="Quick create actions"
                aria-expanded={quickCreateOpen}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#063B47] hover:bg-[#0D6472] text-white text-xs font-semibold transition-colors shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Quick Create</span>
              </button>
              {quickCreateOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-[#0E1F27] border border-[#DCE7EE] dark:border-[#244454] shadow-xl z-40 p-1.5">
                  <div className="px-2.5 py-1.5 border-b border-[#E7F0F5] dark:border-[#213C49] flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#526872]">
                      {portalTitle} Actions
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuickCreateOpen(false)}
                      aria-label="Close quick create"
                      className="text-[#526872] hover:text-[#063B47]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="py-1 space-y-0.5">
                    {quickCreateItems.map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => {
                          setQuickCreateOpen(false);
                          navigate(item.path);
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#F3F8FB] dark:hover:bg-[#152D38] transition-colors"
                      >
                        <p className="text-xs font-semibold text-[#063B47] dark:text-[#ECF6FA]">{item.label}</p>
                        <p className="text-[11px] text-[#526872]">{item.subtitle}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F3F8FB] hover:bg-[#E7F3F8] border border-[#DCE7EE] text-xs text-[#526872] hover:text-[#072D3C] transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick jump...</span>
              <kbd className="inline-flex items-center gap-0.5 text-[10px] font-mono bg-white border border-[#DCE7EE] px-1.5 py-0.5 rounded text-[#526872]">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            {/* Real-Time Presence Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setPresenceOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label="Online team members"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F3F8FB] hover:bg-[#E7F3F8] border border-[#DCE7EE] text-xs font-medium text-[#063B47] transition-colors"
              >
                <Users className="w-3.5 h-3.5 text-[#39B54A]" />
                <span className="font-mono tabular-nums">{presence.length || 1}</span>
              </button>
              {presenceOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-[#DCE7EE] shadow-xl z-40 p-3 space-y-2">
                  <div className="flex items-center justify-between pb-1.5 border-b border-[#E7F0F5]">
                    <p className="text-xs font-bold text-[#063B47]">Online Now ({presence.length})</p>
                    <button type="button" onClick={() => setPresenceOpen(false)} className="text-[#526872] hover:text-[#063B47]">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1.5">
                    {presence.map((p) => (
                      <div key={p.connectionId} className="flex items-start justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-[#F3F8FB]">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#063B47] truncate">{p.name}</p>
                          <p className="text-[11px] text-[#526872] truncate">{p.title}</p>
                        </div>
                        <span className="text-[10px] font-mono text-[#0D6472] shrink-0 uppercase">{p.portal}</span>
                      </div>
                    ))}
                    {presence.length === 0 && (
                      <p className="text-xs text-[#526872] py-2 text-center">You are connected.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Dark/Light Theme Toggle */}
            <ThemeToggle variant="labeled" />

            {/* Live Activity Drawer Trigger (HR & Admin) */}
            {portal !== 'candidate' && (
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                aria-label="Open live activity feed"
                className="relative p-2 rounded-lg bg-[#F3F8FB] hover:bg-[#E7F3F8] border border-[#DCE7EE] text-[#063B47] transition-colors"
              >
                <Activity className="w-4 h-4 text-[#0095D9]" />
              </button>
            )}

            {/* Real-Time Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setPresenceOpen(false);
                }}
                aria-label="Notifications"
                className="relative p-2 rounded-lg bg-[#F3F8FB] hover:bg-[#E7F3F8] border border-[#DCE7EE] text-[#063B47] transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E02D30] text-white text-[10px] font-bold flex items-center justify-center font-mono">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white border border-[#DCE7EE] shadow-xl z-40 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-[#E7F0F5] flex items-center justify-between">
                    <p className="text-xs font-bold text-[#063B47]">Notifications ({unreadCount} unread)</p>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllNotificationsRead()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0D6472] hover:underline"
                      >
                        <CheckCheck className="w-3 h-3" /> Mark all
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#E7F0F5]">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-[#526872] py-8 text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className={`w-full text-left px-3.5 py-2.5 hover:bg-[#F3F8FB] transition-colors ${!n.read ? 'bg-[#0095D9]/6' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className={`text-xs ${!n.read ? 'font-bold text-[#063B47]' : 'font-medium text-[#364F59]'}`}>
                              {n.title}
                            </p>
                            {!n.read && <span className="w-2 h-2 rounded-full bg-[#0095D9] shrink-0 mt-1" />}
                          </div>
                          <p className="text-[11px] text-[#526872] mt-0.5 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {headerAction}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          <div className="mb-6">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#063B47]">{pageTitle}</h1>
            {pageSubtitle && <p className="text-sm text-[#526872] mt-1">{pageSubtitle}</p>}
          </div>
          {children}
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={paletteItems}
        placeholder={`Search ${portalTitle} modules...`}
      />

      {/* Slide-Over Real-Time Activity Feed */}
      {activityOpen && portal !== 'candidate' && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close live activity"
            className="flex-1 bg-[#063B47]/35 backdrop-blur-xs"
            onClick={() => setActivityOpen(false)}
          />
          <aside className="w-full max-w-sm bg-white h-full shadow-2xl border-l border-[#DCE7EE] flex flex-col">
            <div className="px-5 py-4 border-b border-[#E7F0F5] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[#063B47]">Real-Time Activity</h2>
                <p className="text-[11px] text-[#526872]">Live server-verified workspace events</p>
              </div>
              <button type="button" onClick={() => setActivityOpen(false)} className="p-1.5 rounded-lg hover:bg-[#F3F8FB] text-[#526872]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {activities.length === 0 ? (
                <p className="text-xs text-[#526872] py-12 text-center">
                  Changes to stages, interviews, jobs, offers, or messages will appear here immediately.
                </p>
              ) : (
                activities.map((a) => (
                  <div key={a.id} className="rounded-xl bg-[#F4F8FA] border border-[#DCE7EE] p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-[#0D6472]">
                      <span>{a.actorName}</span>
                      <span className="font-mono text-[#526872]">
                        {new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-xs text-[#0C232B] leading-snug">{a.summary}</p>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
