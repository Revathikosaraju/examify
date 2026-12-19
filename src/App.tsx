import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOutFirebase, signInWithGoogle } from './lib/firebase.ts';
import { apiRequest, getDemoToken, setDemoToken } from './lib/api.ts';
import type { NotificationItem, SessionProfile, Subject, Topic, UserRole } from './types.ts';
import { LandingView } from './components/LandingView.tsx';
import { AppShell, type NavSection } from './components/AppShell.tsx';
import { ExamsView } from './components/ExamsView.tsx';
import { QuestionBankView } from './components/QuestionBankView.tsx';
import { CandidateExamWorkspace } from './components/CandidateExamWorkspace.tsx';
import { ResultView } from './components/ResultView.tsx';
import { ReviewsView } from './components/ReviewsView.tsx';
import { ReportingView } from './components/ReportingView.tsx';
import { AdminView } from './components/AdminView.tsx';
import { CandidateResultsView } from './components/CandidateResultsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';

const DEMO_VISITOR_KEY_STORAGE = 'examify_demo_visitor_key';
const DEMO_ROLE_STORAGE = 'examify_demo_role';

function getOrCreateVisitorKey(): string {
  try {
    let key = sessionStorage.getItem(DEMO_VISITOR_KEY_STORAGE);
    if (!key) {
      key = Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem(DEMO_VISITOR_KEY_STORAGE, key);
    }
    return key;
  } catch {
    return 'session-default';
  }
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<SessionProfile | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [activeAttemptId, setActiveAttemptId] = useState<number | null>(() => {
    const param = new URLSearchParams(window.location.search).get('attempt');
    const n = param ? Number(param) : null;
    return n && Number.isInteger(n) ? n : null;
  });
  const [resultAttemptId, setResultAttemptId] = useState<number | null>(null);

  const syncUrlAttempt = (attemptId: number | null) => {
    const url = new URL(window.location.href);
    if (attemptId) {
      url.searchParams.set('attempt', String(attemptId));
    } else {
      url.searchParams.delete('attempt');
    }
    window.history.replaceState({}, '', url.toString());
  };

  const loadWorkspaceMeta = useCallback(async () => {
    const meData = await apiRequest<{ profile: SessionProfile; notifications: NotificationItem[] }>('/api/me');
    setProfile(meData.profile);
    setNotifications(meData.notifications || []);

    const subjData = await apiRequest<{ subjects: Subject[]; topics: Topic[] }>('/api/subjects');
    setSubjects(subjData.subjects || []);
    setTopics(subjData.topics || []);
    return meData.profile;
  }, []);

  const enterDemoRole = useCallback(
    async (role: UserRole, preserveAttempt = false) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        const visitorKey = getOrCreateVisitorKey();
        const res = await fetch('/api/demo/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, visitorKey }),
        });
        if (!res.ok) {
          throw new Error('Unable to initialize demo sandbox.');
        }
        const data = (await res.json()) as { token: string };
        setDemoToken(data.token);
        try {
          sessionStorage.setItem(DEMO_ROLE_STORAGE, role);
        } catch {
          // ignore
        }
        await loadWorkspaceMeta();
        if (!preserveAttempt) {
          setActiveAttemptId(null);
          setResultAttemptId(null);
          syncUrlAttempt(null);
        }
        setActiveSection(role === 'candidate' ? 'exams' : 'overview');
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to start demo session.');
      } finally {
        setAuthBusy(false);
      }
    },
    [loadWorkspaceMeta],
  );

  // Restore Firebase Auth session or isolated Demo Mode session across browser refreshes
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (fbUser && !getDemoToken()) {
        try {
          const p = await loadWorkspaceMeta();
          if (active) {
            setActiveSection(p.role === 'candidate' ? 'exams' : 'overview');
          }
        } catch (err) {
          if (active) setAuthError(err instanceof Error ? err.message : 'Session error.');
        } finally {
          if (active) setBooting(false);
        }
        return;
      }

      // Restore Demo Mode across page reload so active practice attempts recover seamlessly
      try {
        const savedRole = sessionStorage.getItem(DEMO_ROLE_STORAGE) as UserRole | null;
        if (savedRole && ['admin', 'examiner', 'candidate'].includes(savedRole)) {
          await enterDemoRole(savedRole, true);
        }
      } catch {
        // ignore
      } finally {
        if (active) setBooting(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadWorkspaceMeta, enterDemoRole]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      setDemoToken(null);
      try {
        sessionStorage.removeItem(DEMO_ROLE_STORAGE);
      } catch {
        // ignore
      }
      await signInWithGoogle();
      const p = await loadWorkspaceMeta();
      setActiveSection(p.role === 'candidate' ? 'exams' : 'overview');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setDemoToken(null);
    try {
      sessionStorage.removeItem(DEMO_ROLE_STORAGE);
    } catch {
      // ignore
    }
    if (auth.currentUser) {
      await logOutFirebase();
    }
    setProfile(null);
    setActiveAttemptId(null);
    setResultAttemptId(null);
    syncUrlAttempt(null);
  };

  const handleStartAttempt = async (examId: number) => {
    const res = await apiRequest<{ attemptId: number }>('/api/attempts/start', {
      method: 'POST',
      body: JSON.stringify({ examId }),
    });
    setResultAttemptId(null);
    setActiveAttemptId(res.attemptId);
    syncUrlAttempt(res.attemptId);
  };

  const handleOpenAttempt = (attemptId: number) => {
    setResultAttemptId(null);
    setActiveAttemptId(attemptId);
    syncUrlAttempt(attemptId);
  };

  const handleAttemptSubmitted = (attemptId: number) => {
    setActiveAttemptId(null);
    syncUrlAttempt(null);
    setResultAttemptId(attemptId);
  };

  const handleMarkNotifRead = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch {
      // non-critical
    }
  };

  const refreshSubjects = async () => {
    const subjData = await apiRequest<{ subjects: Subject[]; topics: Topic[] }>('/api/subjects');
    setSubjects(subjData.subjects || []);
    setTopics(subjData.topics || []);
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center">
        <p className="text-sm font-medium text-[#556C86]">Loading EXAMIFY...</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <LandingView
        onSignInGoogle={handleGoogleSignIn}
        onEnterDemo={(role) => enterDemoRole(role, false)}
        authBusy={authBusy}
        authError={authError}
      />
    );
  }

  // Full-width distraction-free exam workspace overrides the dashboard shell
  if (activeAttemptId) {
    return (
      <CandidateExamWorkspace
        attemptId={activeAttemptId}
        onExit={() => {
          setActiveAttemptId(null);
          syncUrlAttempt(null);
          setActiveSection('exams');
        }}
        onSubmitted={handleAttemptSubmitted}
      />
    );
  }

  const isStaff = profile.role === 'admin' || profile.role === 'examiner';

  return (
    <AppShell
      profile={profile}
      notifications={notifications}
      activeSection={activeSection}
      onSelectSection={(sec) => {
        setResultAttemptId(null);
        setActiveSection(sec);
      }}
      onMarkNotifRead={(id) => void handleMarkNotifRead(id)}
      onSwitchDemoRole={(role) => void enterDemoRole(role, false)}
      onSignOut={() => void handleSignOut()}
    >
      {resultAttemptId ? (
        <ResultView
          attemptId={resultAttemptId}
          onBack={() => setResultAttemptId(null)}
        />
      ) : activeSection === 'overview' ? (
        isStaff ? (
          <ReportingView mode="overview" onViewResult={(id) => setResultAttemptId(id)} />
        ) : (
          <ExamsView
            profile={profile}
            subjects={subjects}
            onStartAttempt={handleStartAttempt}
            onOpenAttempt={handleOpenAttempt}
            onViewResult={(id) => setResultAttemptId(id)}
          />
        )
      ) : activeSection === 'exams' ? (
        <ExamsView
          profile={profile}
          subjects={subjects}
          onStartAttempt={handleStartAttempt}
          onOpenAttempt={handleOpenAttempt}
          onViewResult={(id) => setResultAttemptId(id)}
        />
      ) : activeSection === 'questions' && isStaff ? (
        <QuestionBankView
          subjects={subjects}
          topics={topics}
          onRefreshSubjects={refreshSubjects}
        />
      ) : activeSection === 'reviews' && isStaff ? (
        <ReviewsView />
      ) : activeSection === 'reports' && isStaff ? (
        <ReportingView mode="reports" onViewResult={(id) => setResultAttemptId(id)} />
      ) : activeSection === 'members' && isStaff ? (
        <AdminView profile={profile} />
      ) : activeSection === 'my-results' ? (
        <CandidateResultsView
          onOpenAttempt={handleOpenAttempt}
          onViewResult={(id) => setResultAttemptId(id)}
          onBrowseExams={() => setActiveSection('exams')}
        />
      ) : (
        <ProfileView
          profile={profile}
          onRefreshSession={async () => {
            await loadWorkspaceMeta();
          }}
        />
      )}
    </AppShell>
  );
}
