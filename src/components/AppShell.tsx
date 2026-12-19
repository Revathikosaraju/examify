import { useState, type ReactNode } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ClipboardCheck,
  FileText,
  LogOut,
  Menu,
  User,
  X,
} from 'lucide-react';
import type { NotificationItem, SessionProfile, UserRole } from '../types.ts';

export type NavSection =
  | 'overview'
  | 'exams'
  | 'questions'
  | 'reviews'
  | 'reports'
  | 'members'
  | 'my-results'
  | 'profile';

interface AppShellProps {
  profile: SessionProfile;
  notifications: NotificationItem[];
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onMarkNotifRead: (id: number) => void;
  onSwitchDemoRole: (role: UserRole) => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({
  profile,
  notifications,
  activeSection,
  onSelectSection,
  onMarkNotifRead,
  onSwitchDemoRole,
  onSignOut,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const isStaff = profile.role === 'admin' || profile.role === 'examiner';
  const unreadCount = notifications.filter((n) => !n.read).length;

  const navItems: { id: NavSection; label: string; icon: typeof BookOpen; show: boolean }[] = [
    { id: 'overview', label: isStaff ? 'Analytics Overview' : 'Dashboard', icon: BarChart3, show: true },
    { id: 'exams', label: isStaff ? 'Exams & Schedules' : 'Available Exams', icon: FileText, show: true },
    { id: 'questions', label: 'Question Bank', icon: BookOpen, show: isStaff },
    { id: 'reviews', label: 'Manual Reviews', icon: ClipboardCheck, show: isStaff },
    { id: 'reports', label: 'Results & Reports', icon: BarChart3, show: isStaff },
    { id: 'members', label: 'Institution & Access', icon: Building2, show: isStaff },
    { id: 'my-results', label: 'My Attempts & Scores', icon: ClipboardCheck, show: !isStaff },
    { id: 'profile', label: 'Profile', icon: User, show: true },
  ];

  const sectionLabel =
    navItems.find((n) => n.id === activeSection)?.label || 'Workspace';

  const roleLabel =
    profile.role === 'admin'
      ? 'Administrator'
      : profile.role === 'examiner'
        ? 'Examiner'
        : 'Candidate';

  return (
    <div className="min-h-screen bg-[#F5F8FC] text-[#213B58] flex">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#213B58]/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 bg-[#FFFFFF] border-r border-[#D9E4F0] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#D9E4F0] flex items-center justify-between">
          <button
            type="button"
            onClick={() => onSelectSection('overview')}
            className="text-lg font-semibold tracking-tight text-[#213B58] whitespace-nowrap cursor-pointer"
          >
            EXAMIFY
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-[#556C86] hover:bg-[#F5F8FC]"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectSection(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#DCEBFA] text-[#213B58]'
                      : 'text-[#556C86] hover:bg-[#F5F8FC] hover:text-[#213B58]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#3776B5]' : 'text-[#768BA3]'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        {/* Demo Mode Role Switcher (strictly in isolated demo mode) */}
        {profile.isDemo && (
          <div className="mx-3 mb-3 p-3 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0]">
            <p className="text-xs font-medium text-[#556C86] mb-2">
              Practice Demo Role
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(['candidate', 'examiner', 'admin'] as UserRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onSwitchDemoRole(r)}
                  className={`px-1.5 py-1.5 text-[11px] font-medium rounded-md transition-colors capitalize cursor-pointer ${
                    profile.role === r
                      ? 'bg-[#3776B5] text-white'
                      : 'bg-white text-[#556C86] border border-[#D9E4F0] hover:text-[#213B58]'
                  }`}
                >
                  {r === 'admin' ? 'Admin' : r === 'examiner' ? 'Faculty' : 'Student'}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="p-3 border-t border-[#D9E4F0]">
          <div className="flex items-center gap-3 px-2 py-2">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.fullName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-[#D9E4F0] shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#DCEBFA] text-[#3776B5] font-semibold text-xs flex items-center justify-center shrink-0">
                {profile.fullName
                  .split(' ')
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join('')
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#213B58] truncate">{profile.fullName}</p>
              <p className="text-xs text-[#556C86] truncate">{roleLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="mt-1 w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#556C86] hover:text-[#B42318] hover:bg-[#FEF3F2] rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {profile.isDemo ? 'Exit Demo Mode' : 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-[#FFFFFF] border-b border-[#D9E4F0] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#556C86] hover:bg-[#F5F8FC]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#556C86] truncate hidden sm:inline">
                {profile.institutionName || 'Personal Workspace'}
              </span>
              <span className="text-[#A8B9CC] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[#213B58] truncate">{sectionLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {profile.isDemo && (
              <span className="text-xs font-medium text-[#8C6213] bg-[#FDF5E2] border border-[#F1C46B]/60 px-2.5 py-1 rounded-md whitespace-nowrap">
                Demo Sandbox
              </span>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative p-2 rounded-lg text-[#556C86] hover:bg-[#F5F8FC] hover:text-[#213B58] transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#3776B5]" />
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-[#FFFFFF] border border-[#D9E4F0] rounded-xl shadow-lg p-3 z-50">
                  <div className="flex items-center justify-between px-2 pb-2 border-b border-[#D9E4F0]">
                    <span className="text-xs font-semibold text-[#213B58]">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[#556C86] hover:text-[#213B58] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#EBF1F7]">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#556C86]">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => onMarkNotifRead(n.id)}
                          className={`w-full text-left px-2 py-2.5 hover:bg-[#F5F8FC] transition-colors cursor-pointer ${
                            n.read ? 'opacity-65' : ''
                          }`}
                        >
                          <p className="text-xs font-medium text-[#213B58]">{n.title}</p>
                          <p className="text-xs text-[#556C86] mt-0.5 leading-snug">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
