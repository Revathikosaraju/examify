import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Clock, FileCheck2, ShieldCheck, Users } from 'lucide-react';
import type { PublicOverview, UserRole } from '../types.ts';

interface LandingViewProps {
  onSignInGoogle: () => Promise<void>;
  onEnterDemo: (role: UserRole) => Promise<void>;
  authBusy: boolean;
  authError: string | null;
}

export function LandingView({ onSignInGoogle, onEnterDemo, authBusy, authError }: LandingViewProps) {
  const [overview, setOverview] = useState<PublicOverview | null>(null);

  useEffect(() => {
    fetch('/api/public/overview')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setOverview(data);
      })
      .catch(() => {
        // Fallback overview text remains visible without breaking the landing page
      });
  }, []);

  return (
    <div className="min-h-screen bg-[#F5F8FC] text-[#213B58] flex flex-col">
      {/* Three-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#D9E4F0]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-xl font-semibold tracking-tight text-[#213B58] whitespace-nowrap shrink-0"
          >
            EXAMIFY
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#556C86]">
            <a href="#workflow" className="hover:text-[#213B58] transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#demo" className="hover:text-[#213B58] transition-colors whitespace-nowrap shrink-0">
              Demo Access
            </a>
            <a href="#bank" className="hover:text-[#213B58] transition-colors whitespace-nowrap shrink-0">
              Question Bank
            </a>
            <a href="#integrity" className="hover:text-[#213B58] transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <button
            type="button"
            onClick={onSignInGoogle}
            disabled={authBusy}
            className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {authBusy ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-16 lg:pt-20 lg:pb-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-[#3776B5] mb-3">
                Academic Assessment Platform
              </p>
              <h1 className="text-4xl lg:text-5xl font-semibold tracking-tight text-[#213B58] leading-[1.12] [text-wrap:balance]">
                Calm, secure online examinations built for real classrooms
              </h1>
              <p className="mt-5 text-base leading-relaxed text-[#556C86] max-w-xl">
                Prepare structured question banks, publish versioned exams, run distraction-free candidate sessions with server-authoritative timers, and evaluate every response with transparent reporting.
              </p>

              {authError && (
                <div className="mt-4 px-4 py-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
                  {authError}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onEnterDemo('candidate')}
                  disabled={authBusy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  Try Candidate Demo
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#demo"
                  className="inline-flex items-center px-5 py-2.5 text-sm font-medium text-[#213B58] bg-[#FFFFFF] hover:bg-[#DCEBFA]/50 border border-[#D9E4F0] rounded-lg transition-colors whitespace-nowrap"
                >
                  Explore All Roles
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-[#D9E4F0] bg-[#DCEBFA]/40">
                <img
                  src="/src/assets/images/hero_examify_workspace_1797673696720.jpg"
                  alt="Calm sunlit university desk with a laptop prepared for an online examination"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-width Metric Strip below Hero Split */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-[#D9E4F0] rounded-xl bg-[#FFFFFF] divide-y lg:divide-y-0 lg:divide-x divide-[#D9E4F0]">
            <div className="p-6">
              <p className="text-2xl font-semibold text-[#213B58] tabular-nums">
                {overview?.questionCount ?? 110}
              </p>
              <p className="mt-1 text-sm text-[#556C86]">Original demo questions</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-semibold text-[#213B58] tabular-nums">
                {overview?.examCount ?? 3}
              </p>
              <p className="mt-1 text-sm text-[#556C86]">Published sample exams</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-semibold text-[#213B58] tabular-nums">4 Types</p>
              <p className="mt-1 text-sm text-[#556C86]">MCQ, Multi, True/False, Written</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-semibold text-[#213B58] tabular-nums">Server-Side</p>
              <p className="mt-1 text-sm text-[#556C86]">Protected answer evaluation</p>
            </div>
          </div>
        </section>

        {/* Demo Access Section */}
        <section id="demo" className="border-t border-[#D9E4F0] bg-[#FFFFFF]">
          <div className="max-w-7xl mx-auto px-6 py-16">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl lg:text-3xl font-semibold tracking-tight text-[#213B58]">
                Isolated Practice Demo Access
              </h2>
              <p className="mt-2 text-sm text-[#556C86]">
                Inspect every workflow inside {overview?.institutionName || 'Northbridge Institute of Technology'} without creating an account or affecting real records.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                {
                  role: 'candidate' as UserRole,
                  name: 'Maya Patel',
                  label: 'Candidate Demo',
                  avatar: '/src/assets/images/avatar_candidate_student_1797673696943.jpg',
                  summary: 'Take timed practice exams with autosave, question navigator, review flags, and instant score reports.',
                  cta: 'Enter as Candidate',
                },
                {
                  role: 'examiner' as UserRole,
                  name: 'Prof. David Chen',
                  label: 'Examiner Demo',
                  avatar: '/src/assets/images/avatar_examiner_prof_1797673696558.jpg',
                  summary: 'Manage the 110-question bank, launch exams with the step-by-step wizard, and grade short-answer submissions.',
                  cta: 'Enter as Examiner',
                },
                {
                  role: 'admin' as UserRole,
                  name: 'Dr. Elena Nair',
                  label: 'Administrator Demo',
                  avatar: '/src/assets/images/avatar_admin_dean_1797673697506.jpg',
                  summary: 'Review institutional analytics, cohort pass rates, CSV exports, member invitations, and audit activity.',
                  cta: 'Enter as Admin',
                },
              ].map((item) => (
                <article
                  key={item.role}
                  className="flex flex-col p-6 rounded-xl border border-[#D9E4F0] bg-[#F5F8FC]/60"
                >
                  <div className="flex items-center gap-3.5 mb-4">
                    <img
                      src={item.avatar}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-full object-cover border border-[#D9E4F0] shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-[#213B58] truncate">
                        {item.label}
                      </h3>
                      <p className="text-xs text-[#556C86] truncate">{item.name}</p>
                    </div>
                  </div>
                  <p className="text-sm text-[#556C86] leading-relaxed flex-1">
                    {item.summary}
                  </p>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => onEnterDemo(item.role)}
                    className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#213B58] bg-[#FFFFFF] hover:bg-[#DCEBFA] border border-[#D9E4F0] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {item.cta}
                    <ArrowRight className="w-4 h-4 text-[#3776B5]" />
                  </button>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Demo Question Bank & Sample Exams Breakdown */}
        <section id="bank" className="max-w-7xl mx-auto px-6 py-16">
          <div className="grid lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <h2 className="text-2xl lg:text-3xl font-semibold tracking-tight text-[#213B58]">
                Ready-to-use Practice Question Bank
              </h2>
              <p className="mt-3 text-sm text-[#556C86] leading-relaxed">
                Every question in the demo environment is original educational material organized by subject, topic, difficulty, and marks—with answer keys kept strictly on the backend.
              </p>

              <div className="mt-6 divide-y divide-[#D9E4F0] border-y border-[#D9E4F0]">
                {(overview?.subjects?.length
                  ? overview.subjects
                  : [
                      { id: 1, name: 'JavaScript', code: 'JS', description: 'Closures, async event loop, data types, ES modules', questionCount: 30 },
                      { id: 2, name: 'HTML/CSS', code: 'HTMLCSS', description: 'Semantics, Flexbox, Grid, accessibility', questionCount: 30 },
                      { id: 3, name: 'Angular', code: 'ANGULAR', description: 'Signals, standalone components, DI, RxJS', questionCount: 30 },
                      { id: 4, name: 'Git', code: 'GIT', description: 'Branching, rebasing, recovery, security', questionCount: 20 },
                    ]
                ).map((s) => (
                  <div key={s.code} className="py-4 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#213B58]">{s.name}</p>
                      <p className="text-xs text-[#556C86] mt-0.5 truncate">{s.description}</p>
                    </div>
                    <span className="text-sm font-mono font-medium text-[#3776B5] tabular-nums whitespace-nowrap shrink-0">
                      {s.questionCount} items
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-xl border border-[#D9E4F0] overflow-hidden bg-[#FFFFFF]">
                <img
                  src="/src/assets/images/banner_academic_desk_1797673695854.jpg"
                  alt="Minimalist study desk representing calm exam preparation"
                  referrerPolicy="no-referrer"
                  className="w-full h-44 object-cover"
                />
                <div className="p-6 divide-y divide-[#D9E4F0]">
                  {(overview?.sampleExams || []).map((ex) => (
                    <div key={ex.id} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-[#213B58]">{ex.title}</h3>
                        <p className="text-xs text-[#556C86] mt-1">
                          {ex.durationMinutes} min · {Number(ex.totalMarks)} marks
                          {ex.negativeMarkingEnabled ? ' · Negative marking' : ' · No negative marking'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEnterDemo('candidate')}
                        className="px-3.5 py-2 text-xs font-medium text-[#3776B5] bg-[#DCEBFA]/60 hover:bg-[#DCEBFA] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Practice Now
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Workflow & Integrity */}
        <section id="workflow" className="border-t border-[#D9E4F0] bg-[#FFFFFF]">
          <div className="max-w-7xl mx-auto px-6 py-16">
            <h2 className="text-2xl lg:text-3xl font-semibold tracking-tight text-[#213B58] mb-10">
              End-to-End Assessment Workflow
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                { icon: BookOpen, step: '01. Author Bank', desc: 'Organize single MCQ, multi-select, true/false, and written questions with rubrics and private answer keys.' },
                { icon: Clock, step: '02. Version & Schedule', desc: 'Publish immutable exam snapshots with server-enforced start windows, duration limits, and negative marking.' },
                { icon: FileCheck2, step: '03. Conduct Safely', desc: 'Autosave responses during active attempts, restore progress across refreshes, and block late edits at expiry.' },
                { icon: Users, step: '04. Review & Report', desc: 'Evaluate objective answers automatically, grade short answers manually, publish results, and export CSV reports.' },
              ].map((w) => {
                const Icon = w.icon;
                return (
                  <div key={w.step}>
                    <div className="w-9 h-9 rounded-lg bg-[#DCEBFA] text-[#3776B5] flex items-center justify-center mb-4">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-base font-semibold text-[#213B58]">{w.step}</h3>
                    <p className="mt-2 text-sm text-[#556C86] leading-relaxed">{w.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="integrity" className="max-w-7xl mx-auto px-6 py-14">
          <div className="p-6 lg:p-8 rounded-xl border border-[#D9E4F0] bg-[#FFFFFF] flex flex-col lg:flex-row lg:items-center gap-6 justify-between">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-[#3776B5] mb-2">
                <ShieldCheck className="w-4 h-4" />
                <span className="text-xs font-semibold">Privacy & Integrity Standard</span>
              </div>
              <h3 className="text-lg font-semibold text-[#213B58]">
                Respectful, transparent examination safeguards
              </h3>
              <p className="mt-1.5 text-sm text-[#556C86] leading-relaxed">
                EXAMIFY protects answer keys exclusively on the server, locks exam grading rules via versioned snapshots once attempts begin, and avoids invasive camera or microphone surveillance. Browser tab tracking cannot guarantee cheating prevention and is intentionally not claimed as absolute proctoring.
              </p>
            </div>
            <div className="flex flex-col gap-2 text-sm text-[#213B58] shrink-0">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#3776B5]" />
                Server-authoritative deadlines
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#3776B5]" />
                Duplicate submission protection
              </span>
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#3776B5]" />
                Institution-isolated reporting
              </span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#D9E4F0] bg-[#FFFFFF]">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#556C86]">
          <span>EXAMIFY — Online Examination and Assessment Platform</span>
          <span>PostgreSQL · Server-Side Evaluation · Accessible Design</span>
        </div>
      </footer>
    </div>
  );
}
