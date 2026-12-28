import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  CheckSquare,
  ClipboardCheck,
  Compass,
  CreditCard,
  FileClock,
  FileText,
  FolderArchive,
  FolderPlus,
  Globe,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Receipt,
  Settings,
  Shield,
  ShieldAlert,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './components/AuthContext.tsx';
import { AdminWorkspace, type AdminTab } from './components/AdminWorkspace.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { BrandWorkspace, type BrandTab } from './components/BrandWorkspace.tsx';
import { ClipperWorkspace, type ClipperTab } from './components/ClipperWorkspace.tsx';
import {
  OnboardingScreen,
  PublicFooter,
  PublicHeader,
  PublicPages,
  pathToPublicPage,
  publicPageToPath,
  type PublicPageKey,
} from './components/PublicPages.tsx';
import { ToastBanner } from './components/UiPrimitives.tsx';

type AppMode = 'public' | 'workspace';
type WorkspaceRoleView = 'admin' | 'brand' | 'clipper';

const PENDING_CAMPAIGN_KEY = 'tesract_pending_campaign_id';

function readPendingCampaignId(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_CAMPAIGN_KEY);
    if (!raw || !/^\d+$/.test(raw)) return null;
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function writePendingCampaignId(id: number | null) {
  if (typeof window === 'undefined') return;
  try {
    if (id && Number.isInteger(id) && id > 0) {
      window.sessionStorage.setItem(PENDING_CAMPAIGN_KEY, String(id));
    } else {
      window.sessionStorage.removeItem(PENDING_CAMPAIGN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function TesractApp() {
  const { profile, loading, selectingRole, unreadNotifications, logout, toast, clearToast } = useAuth();
  const [mode, setMode] = useState<AppMode>('public');
  const [publicPage, setPublicPage] = useState<PublicPageKey>(() =>
    typeof window !== 'undefined' ? pathToPublicPage(window.location.pathname) : 'home',
  );
  const [roleView, setRoleView] = useState<WorkspaceRoleView>('clipper');
  const [clipperTab, setClipperTab] = useState<ClipperTab>('overview');
  const [brandTab, setBrandTab] = useState<BrandTab>('overview');
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingCampaignId, setPendingCampaignIdState] = useState<number | null>(() =>
    readPendingCampaignId(),
  );

  const setPendingCampaignId = (id: number | null) => {
    writePendingCampaignId(id);
    setPendingCampaignIdState(id);
  };

  useEffect(() => {
    if (profile?.role === 'admin' || profile?.role === 'brand' || profile?.role === 'clipper') {
      setRoleView(profile.role);
    }
  }, [profile?.role]);

  // Automatically redirect returning authenticated users on auth pages or /app to their saved DB role workspace
  useEffect(() => {
    if (loading || !profile) return;
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    const cleanPath = pathname.replace(/\/+$/, '') || '/';
    const isAdminLoginRoute = cleanPath === '/admin' || cleanPath === '/admin/login';

    // On /admin/login: only authorized admins proceed directly into the Admin Console.
    // Non-admin users stay on /admin/login so they see the explicit Access Denied screen.
    if (isAdminLoginRoute) {
      if (profile.role === 'admin') {
        setRoleView('admin');
        setAdminTab('overview');
        setPendingCampaignId(null);
        setMode('workspace');
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/app');
        }
      }
      return;
    }

    const isReady = profile.onboardingComplete || profile.role === 'admin';
    if (!isReady) return;
    const isAuthRoute =
      cleanPath === '/login' ||
      cleanPath === '/register/brand' ||
      cleanPath === '/register/clipper' ||
      cleanPath === '/get-started' ||
      cleanPath.startsWith('/app');
    if (isAuthRoute) {
      setRoleView(profile.role);
      if (pendingCampaignId) {
        if (profile.role === 'clipper') {
          setClipperTab('campaigns');
        } else {
          // Brand and Admin accounts cannot join campaigns as Clippers
          setPendingCampaignId(null);
        }
      }
      setMode('workspace');
      if (typeof window !== 'undefined' && cleanPath !== '/app') {
        window.history.replaceState({}, '', '/app');
      }
    }
  }, [loading, profile, pendingCampaignId]);

  // Real browser route synchronization for public pages
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.startsWith('/app')) {
        if (profile) {
          setRoleView(profile.role);
          setMode('workspace');
        }
        return;
      }
      setMode('public');
      setPublicPage(pathToPublicPage(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [profile]);

  const navigatePublic = (p: PublicPageKey) => {
    setMode('public');
    setPublicPage(p);
    const nextPath = publicPageToPath(p);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading || selectingRole) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <BrandMark />
      </div>
    );
  }

  // Signed in, non-admin first-time user must select role (Brand or Clipper) and complete onboarding
  // (Skip onboarding redirect while viewing the dedicated /admin/login Access Denied screen.)
  if (
    profile &&
    !profile.onboardingComplete &&
    profile.role !== 'admin' &&
    !(mode === 'public' && publicPage === 'admin-login')
  ) {
    return (
      <>
        <OnboardingScreen
          onComplete={(selectedRole) => {
            setRoleView(selectedRole);
            if (pendingCampaignId) {
              if (selectedRole === 'clipper') {
                setClipperTab('campaigns');
              } else {
                setPendingCampaignId(null);
              }
            }
            setMode('workspace');
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', '/app');
            }
          }}
        />
        <ToastBanner toast={toast} onDismiss={clearToast} />
      </>
    );
  }

  const openWorkspace = () => {
    if (profile) {
      setRoleView(profile.role);
      if (pendingCampaignId) {
        if (profile.role === 'clipper') {
          setClipperTab('campaigns');
        } else {
          setPendingCampaignId(null);
        }
      }
      setMode('workspace');
      if (typeof window !== 'undefined' && window.location.pathname !== '/app') {
        window.history.pushState({}, '', '/app');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      navigatePublic('login');
    }
  };

  if (mode === 'public' || !profile) {
    return (
      <div className="min-h-screen flex flex-col bg-canvas text-ink">
        <PublicHeader
          page={publicPage}
          onNavigate={navigatePublic}
          onOpenWorkspace={openWorkspace}
        />
        <main className="flex-1">
          <PublicPages
            page={publicPage}
            onNavigate={navigatePublic}
            onOpenWorkspace={openWorkspace}
            onRequireClipperLogin={(campaignId) => {
              setPendingCampaignId(campaignId);
              navigatePublic('register-clipper');
            }}
          />
        </main>
        <PublicFooter onNavigate={navigatePublic} />
        <ToastBanner toast={toast} onDismiss={clearToast} />
      </div>
    );
  }

  type NavItem = { key: string; label: string; icon: typeof LayoutDashboard };
  type NavGroup = { section: string; items: NavItem[] };

  const adminNavGroups: NavGroup[] = [
    {
      section: 'Overview',
      items: [
        { key: 'overview', label: 'Dashboard', icon: LayoutDashboard },
        { key: 'activity', label: 'Platform Activity', icon: Activity },
      ],
    },
    {
      section: 'Marketplace',
      items: [
        { key: 'campaign-approvals', label: 'Campaign Approvals', icon: ClipboardCheck },
        { key: 'campaigns', label: 'Campaign Management', icon: Briefcase },
        { key: 'brands', label: 'Brand Management', icon: Building2 },
        { key: 'clippers', label: 'Clipper Management', icon: Users },
      ],
    },
    {
      section: 'Operations',
      items: [
        { key: 'assets', label: 'Footage & Assets', icon: FolderArchive },
        { key: 'submissions', label: 'View Verification', icon: CheckSquare },
        { key: 'fraud', label: 'Fraud & Risk Review', icon: ShieldAlert },
      ],
    },
    {
      section: 'Finance',
      items: [
        { key: 'withdrawals', label: 'Withdrawal Requests', icon: CreditCard },
        { key: 'pool-payouts', label: 'Pool Payouts', icon: Layers },
        { key: 'payments', label: 'Payment Records', icon: Receipt },
        { key: 'ledger', label: 'Financial Ledger', icon: BookOpen },
      ],
    },
    {
      section: 'Public Website',
      items: [
        { key: 'public-website', label: 'Public Website', icon: Globe },
      ],
    },
    {
      section: 'Platform',
      items: [
        { key: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
        { key: 'audit-logs', label: 'Audit Logs', icon: FileClock },
        { key: 'support', label: 'Support Queue', icon: HelpCircle },
        { key: 'faqs', label: 'FAQs CMS', icon: FileText },
        { key: 'admins', label: 'Access & Roles', icon: Shield },
        { key: 'platform-settings', label: 'Platform Settings', icon: Settings },
      ],
    },
  ];

  const activeNav: NavItem[] =
    roleView === 'admin'
      ? adminNavGroups.flatMap((g) => g.items)
      : roleView === 'brand'
        ? [
            { key: 'overview', label: 'Overview', icon: LayoutDashboard },
            { key: 'create', label: 'Create Campaign', icon: FolderPlus },
            { key: 'campaigns', label: 'Campaigns & Footage', icon: Briefcase },
            { key: 'submissions', label: 'Submissions', icon: CheckSquare },
            { key: 'analytics', label: 'Analytics', icon: BarChart3 },
            { key: 'budgets', label: 'Budget Management', icon: Wallet },
            { key: 'reports', label: 'Reports', icon: FileText },
            { key: 'notifications', label: 'Notifications', icon: Bell },
            { key: 'settings', label: 'Settings', icon: Settings },
            { key: 'support', label: 'Support', icon: HelpCircle },
          ]
        : [
            { key: 'overview', label: 'Overview', icon: LayoutDashboard },
            { key: 'campaigns', label: 'Discover Campaigns', icon: Compass },
            { key: 'submissions', label: 'Submissions (7d)', icon: CheckSquare },
            { key: 'earnings', label: 'Earnings', icon: BarChart3 },
            { key: 'wallet', label: 'Wallet & Payouts', icon: Wallet },
            { key: 'socials', label: 'Social Accounts', icon: Link2 },
            { key: 'notifications', label: 'Notifications', icon: Bell },
            { key: 'settings', label: 'Settings', icon: Settings },
            { key: 'support', label: 'Support', icon: HelpCircle },
          ];

  const currentTab =
    roleView === 'admin' ? adminTab : roleView === 'brand' ? brandTab : clipperTab;

  const setCurrentTab = (k: string) => {
    if (roleView === 'admin') setAdminTab(k as AdminTab);
    else if (roleView === 'brand') setBrandTab(k as BrandTab);
    else setClipperTab(k as ClipperTab);
    setSidebarOpen(false);
  };

  const roleLabel = roleView === 'admin' ? 'Admin' : roleView === 'brand' ? 'Brand' : 'Clipper';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-sidebar">
      <div className="h-[72px] px-5 border-b border-line-soft flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => navigatePublic('home')}
          aria-label="Back to TESRACT public site"
        >
          <BrandMark size={22} />
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-full text-ink-3 hover:text-ink hover:bg-subtle-hover transition-colors"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Admin Workspace Switcher (RBAC-safe: only visible to actual admins) */}
      {profile.role === 'admin' && (
        <div className="px-4 pt-4 pb-1">
          <div className="grid grid-cols-3 rounded-full ts-toggle-track p-1">
            {(['admin', 'brand', 'clipper'] as WorkspaceRoleView[]).map((rv) => (
              <button
                key={rv}
                type="button"
                onClick={() => setRoleView(rv)}
                className={`py-1.5 text-[11px] font-medium rounded-full capitalize transition-colors ${
                  roleView === rv
                    ? 'ts-nav-active'
                    : 'text-ink-3 hover:text-ink border border-transparent'
                }`}
              >
                {rv}
              </button>
            ))}
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Workspace navigation">
        {roleView === 'admin' ? (
          adminNavGroups.map((group) => (
            <div key={group.section} className="space-y-1">
              <p className="px-3.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-4">
                {group.section}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = currentTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setCurrentTab(item.key)}
                    className={`w-full px-3.5 py-2 text-[13px] font-medium rounded-full flex items-center justify-between gap-2 transition-all ${
                      active
                        ? 'ts-nav-active'
                        : 'text-ink-3 hover:text-ink hover:bg-subtle border border-transparent'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-accent-aqua' : 'text-ink-4'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))
        ) : (
          <div className="space-y-1">
            {activeNav.map((item) => {
              const Icon = item.icon;
              const active = currentTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setCurrentTab(item.key)}
                  className={`w-full px-3.5 py-2.5 text-[13px] font-medium rounded-full flex items-center justify-between gap-2 transition-all ${
                    active
                      ? 'ts-nav-active'
                      : 'text-ink-3 hover:text-ink hover:bg-subtle border border-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-accent-aqua' : 'text-ink-4'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === 'notifications' && unreadNotifications > 0 && (
                    <span className="font-mono text-[11px] text-accent-aqua tabular-nums">
                      {unreadNotifications}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-line-soft space-y-3 shrink-0">
        <div className="px-2">
          <p className="text-xs font-medium text-ink truncate">{profile.displayName}</p>
          <p className="text-[11px] text-ink-4 truncate capitalize">
            {profile.role} · {profile.email}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => navigatePublic('home')}
            className="py-2 px-3 text-xs ref-btn-outline inline-flex items-center justify-center gap-1.5"
          >
            <Globe className="w-3.5 h-3.5" /> Website
          </button>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigatePublic('home');
            }}
            className="py-2 px-3 text-xs ts-danger-btn inline-flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  const activeLabel =
    activeNav.find((n) => n.key === currentTab)?.label ??
    (currentTab === 'notifications' ? 'Notifications' : 'Dashboard');

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-line-soft sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 ts-overlay backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-72 max-w-[84vw] border-r border-line h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col bg-canvas">
        <header className="h-[72px] px-5 lg:px-8 ts-header-workspace backdrop-blur-md sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-full border border-line-strong text-ink hover:bg-subtle transition-colors"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <p className="text-[13px] text-ink-3 truncate">
              <span>{roleLabel}</span>
              <span className="mx-2 text-ink-faint">/</span>
              <span className="text-ink font-medium">{activeLabel}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCurrentTab('notifications')}
            className="px-3.5 py-2 text-xs ref-btn-outline inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Bell className="w-3.5 h-3.5 text-accent-aqua" />
            {unreadNotifications > 0 ? `${unreadNotifications} Unread` : 'Notifications'}
          </button>
        </header>

        <main className="flex-1 px-5 py-7 lg:px-9 lg:py-9 max-w-[1380px] w-full mx-auto ts-panel-enter">
          {roleView === 'admin' && <AdminWorkspace tab={adminTab} setTab={setAdminTab} />}
          {roleView === 'brand' && <BrandWorkspace tab={brandTab} setTab={setBrandTab} />}
          {roleView === 'clipper' && (
            <ClipperWorkspace
              tab={clipperTab}
              setTab={setClipperTab}
              pendingCampaignId={pendingCampaignId}
              onPendingCampaignConsumed={() => setPendingCampaignId(null)}
            />
          )}
        </main>
      </div>

      <ToastBanner toast={toast} onDismiss={clearToast} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <TesractApp />
    </AuthProvider>
  );
}
