import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RotateCcw,
  WifiOff,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AttemptSessionPayload, SavedAnswerRecord } from '../types.ts';

interface CandidateExamWorkspaceProps {
  attemptId: number;
  onExit: () => void;
  onSubmitted: (attemptId: number) => void;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'retrying' | 'offline' | 'error';

function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function isRecordAnswered(rec?: SavedAnswerRecord): boolean {
  if (!rec) return false;
  return (
    (rec.selectedOptionIds && rec.selectedOptionIds.length > 0) ||
    rec.booleanAnswer === true ||
    rec.booleanAnswer === false ||
    Boolean(rec.textAnswer && rec.textAnswer.trim().length > 0)
  );
}

export function CandidateExamWorkspace({
  attemptId,
  onExit,
  onSubmitted,
}: CandidateExamWorkspaceProps) {
  const [session, setSession] = useState<AttemptSessionPayload | null>(null);
  const [answers, setAnswers] = useState<Record<number, SavedAnswerRecord>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);

  const serverOffsetRef = useRef<number>(0);
  const pendingSavesRef = useRef<Map<number, SavedAnswerRecord>>(new Map());
  const shortAnswerTimerRef = useRef<number | null>(null);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      void flushPendingSaves();
    };
    const goOffline = () => {
      setOnline(false);
      setSaveStatus('offline');
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<AttemptSessionPayload>(`/api/attempts/${attemptId}`);
      if (data.attempt.status !== 'in_progress') {
        onSubmitted(attemptId);
        return;
      }
      serverOffsetRef.current = new Date(data.attempt.serverNow).getTime() - Date.now();
      const map: Record<number, SavedAnswerRecord> = {};
      for (const a of data.answers) {
        map[a.questionId] = {
          questionId: a.questionId,
          selectedOptionIds: a.selectedOptionIds || [],
          booleanAnswer: a.booleanAnswer ?? null,
          textAnswer: a.textAnswer ?? null,
          markedForReview: Boolean(a.markedForReview),
          updatedAt: a.updatedAt,
        };
      }
      setAnswers(map);
      setSession(data);
      const deadlineMs = new Date(data.attempt.deadlineAt).getTime();
      setRemainingMs(Math.max(0, deadlineMs - (Date.now() + serverOffsetRef.current)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load examination session.');
    } finally {
      setLoading(false);
    }
  }, [attemptId, onSubmitted]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const performSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      // Flush any last pending answer writes before finalizing
      const entries = Array.from(pendingSavesRef.current.values());
      for (const rec of entries) {
        try {
          await apiRequest(`/api/attempts/${attemptId}/answers`, {
            method: 'PUT',
            body: JSON.stringify(rec),
          });
          pendingSavesRef.current.delete(rec.questionId);
        } catch {
          // Server will reject if expired; proceed to finalize safely
        }
      }
      await apiRequest(`/api/attempts/${attemptId}/submit`, { method: 'POST' });
      onSubmitted(attemptId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit exam. Please retry.');
      setSubmitting(false);
    }
  }, [attemptId, onSubmitted, submitting]);

  // Server-authoritative countdown timer tick
  useEffect(() => {
    if (!session) return;
    const deadlineMs = new Date(session.attempt.deadlineAt).getTime();
    const interval = window.setInterval(() => {
      const rem = deadlineMs - (Date.now() + serverOffsetRef.current);
      setRemainingMs(Math.max(0, rem));
      if (rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        window.clearInterval(interval);
        void performSubmit();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [session, performSubmit]);

  const persistAnswer = useCallback(
    async (record: SavedAnswerRecord) => {
      pendingSavesRef.current.set(record.questionId, record);
      if (!navigator.onLine) {
        setSaveStatus('offline');
        return;
      }
      setSaveStatus('saving');
      try {
        const res = await apiRequest<{ saved: boolean; serverNow: string }>(
          `/api/attempts/${attemptId}/answers`,
          {
            method: 'PUT',
            body: JSON.stringify({
              questionId: record.questionId,
              selectedOptionIds: record.selectedOptionIds,
              booleanAnswer: record.booleanAnswer,
              textAnswer: record.textAnswer,
              markedForReview: record.markedForReview,
            }),
          },
        );
        serverOffsetRef.current = new Date(res.serverNow).getTime() - Date.now();
        pendingSavesRef.current.delete(record.questionId);
        if (pendingSavesRef.current.size === 0) {
          setSaveStatus('saved');
        }
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 409) {
          // Attempt expired or already submitted on server
          onSubmitted(attemptId);
          return;
        }
        setSaveStatus('retrying');
      }
    },
    [attemptId, onSubmitted],
  );

  const flushPendingSaves = useCallback(async () => {
    const entries = Array.from(pendingSavesRef.current.values());
    for (const rec of entries) {
      await persistAnswer(rec);
    }
  }, [persistAnswer]);

  // Retry failed unsaved answers politely every 6 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (pendingSavesRef.current.size > 0 && navigator.onLine) {
        void flushPendingSaves();
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [flushPendingSaves]);

  const updateAnswer = useCallback(
    (questionId: number, patch: Partial<SavedAnswerRecord>, debounceMs = 0) => {
      setAnswers((prev) => {
        const base: SavedAnswerRecord = prev[questionId] || {
          questionId,
          selectedOptionIds: [],
          booleanAnswer: null,
          textAnswer: null,
          markedForReview: false,
        };
        const updated: SavedAnswerRecord = { ...base, ...patch };
        if (debounceMs > 0) {
          pendingSavesRef.current.set(questionId, updated);
          setSaveStatus(navigator.onLine ? 'saving' : 'offline');
          if (shortAnswerTimerRef.current) window.clearTimeout(shortAnswerTimerRef.current);
          shortAnswerTimerRef.current = window.setTimeout(() => {
            void persistAnswer(updated);
          }, debounceMs);
        } else {
          void persistAnswer(updated);
        }
        return { ...prev, [questionId]: updated };
      });
    },
    [persistAnswer],
  );

  // Keyboard shortcuts for calm accessible navigation
  useEffect(() => {
    if (!session || submitModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.key === 'ArrowRight') {
        setCurrentIndex((i) => Math.min(session.questions.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key.toLowerCase() === 'm') {
        const q = session.questions[currentIndex];
        if (q) {
          const cur = answers[q.id]?.markedForReview ?? false;
          updateAnswer(q.id, { markedForReview: !cur });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, submitModalOpen, currentIndex, answers, updateAnswer]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center p-6">
        <div className="text-center">
          <p className="text-sm font-medium text-[#213B58]">Loading exam workspace...</p>
          <p className="text-xs text-[#556C86] mt-1">Synchronizing server deadline and saved answers.</p>
        </div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#D9E4F0] rounded-xl p-6 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-[#B42318] mx-auto" />
          <p className="text-sm text-[#213B58]">{error}</p>
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] rounded-lg cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const questions = session.questions;
  const currentQ = questions[currentIndex];
  const currentAns = answers[currentQ.id] || {
    questionId: currentQ.id,
    selectedOptionIds: [],
    booleanAnswer: null,
    textAnswer: null,
    markedForReview: false,
  };

  const answeredCount = questions.filter((q) => isRecordAnswered(answers[q.id])).length;
  const unansweredCount = questions.length - answeredCount;
  const markedCount = questions.filter((q) => answers[q.id]?.markedForReview).length;
  const progressPct = questions.length ? Math.round((answeredCount / questions.length) * 100) : 0;

  const isWarningTime = remainingMs <= 5 * 60 * 1000 && remainingMs > 60 * 1000;
  const isCriticalTime = remainingMs <= 60 * 1000;

  const saveLabel =
    !online || saveStatus === 'offline'
      ? 'Offline — changes queued'
      : saveStatus === 'saving'
        ? 'Saving...'
        : saveStatus === 'retrying'
          ? 'Unsaved — retrying'
          : 'All answers saved';

  return (
    <div className="min-h-screen bg-[#F5F8FC] text-[#213B58] flex flex-col">
      {/* Focused Exam Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#D9E4F0] px-4 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="min-w-0 flex items-center gap-3">
          <span className="text-base font-semibold tracking-tight text-[#213B58] hidden sm:inline">
            EXAMIFY
          </span>
          <span className="text-[#CBD8E6] hidden sm:inline" aria-hidden="true">
            |
          </span>
          <h1 className="text-sm sm:text-base font-semibold text-[#213B58] truncate">
            {session.exam.title}
          </h1>
        </div>

        <div className="flex items-center gap-3 sm:gap-5 shrink-0">
          {/* Save status indicator */}
          <div
            aria-live="polite"
            className="hidden md:flex items-center gap-1.5 text-xs font-medium text-[#556C86]"
          >
            {saveStatus === 'offline' || !online ? (
              <WifiOff className="w-3.5 h-3.5 text-[#B42318]" />
            ) : saveStatus === 'retrying' ? (
              <AlertCircle className="w-3.5 h-3.5 text-[#8C6213]" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#3776B5]" />
            )}
            <span>{saveLabel}</span>
          </div>

          {/* Authoritative Countdown Timer */}
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border font-mono text-sm font-semibold tabular-nums ${
              isCriticalTime
                ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                : isWarningTime
                  ? 'bg-[#FDF5E2] border-[#F1C46B] text-[#7A520B]'
                  : 'bg-[#F5F8FC] border-[#D9E4F0] text-[#213B58]'
            }`}
            aria-label={`Time remaining ${formatRemaining(remainingMs)}`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            {formatRemaining(remainingMs)}
          </div>

          <button
            type="button"
            onClick={() => setSubmitModalOpen(true)}
            className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Submit Exam
          </button>
        </div>
      </header>

      {/* Progress Strip */}
      <div className="h-1 bg-[#DCEBFA] w-full">
        <div
          className="h-full bg-[#3776B5] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {error && (
        <div className="max-w-7xl w-full mx-auto px-4 lg:px-8 pt-4">
          <div className="px-4 py-2.5 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318] flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => void flushPendingSaves()} className="text-xs font-medium underline cursor-pointer">
              Retry Save
            </button>
          </div>
        </div>
      )}

      {/* Full-Width Workspace Split */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 lg:px-8 py-6 grid lg:grid-cols-12 gap-6 items-start">
        {/* Main Question Stage */}
        <section className="lg:col-span-8 xl:col-span-9 bg-white border border-[#D9E4F0] rounded-xl p-6 lg:p-8 flex flex-col min-h-[480px]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EBF1F7]">
            <div className="flex items-center gap-2 text-xs text-[#556C86]">
              <span className="font-semibold text-[#213B58] tabular-nums">
                Question {currentIndex + 1} of {questions.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>{currentQ.subjectName}</span>
              {currentQ.topicName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{currentQ.topicName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-medium text-[#3776B5]">
                {currentQ.marks} mark{currentQ.marks === 1 ? '' : 's'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => updateAnswer(currentQ.id, { markedForReview: !currentAns.markedForReview })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                currentAns.markedForReview
                  ? 'bg-[#FDF5E2] border-[#F1C46B] text-[#7A520B]'
                  : 'bg-white border-[#D9E4F0] text-[#556C86] hover:bg-[#F5F8FC]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              {currentAns.markedForReview ? 'Marked for Review' : 'Mark for Review'}
            </button>
          </div>

          <div className="py-6 flex-1 space-y-5">
            <div>
              <p className="text-xs font-medium text-[#556C86] mb-2">
                {currentQ.type === 'single_mcq'
                  ? 'Select one answer'
                  : currentQ.type === 'multi_mcq'
                    ? 'Select all answers that apply'
                    : currentQ.type === 'true_false'
                      ? 'Select True or False'
                      : 'Written short answer (reviewed by examiner)'}
              </p>
              <h2 className="text-lg lg:text-xl font-medium text-[#213B58] leading-relaxed">
                {currentQ.prompt}
              </h2>
            </div>

            {currentQ.codeSnippet && (
              <pre className="p-4 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0] overflow-x-auto text-sm font-mono text-[#213B58] leading-relaxed">
                <code>{currentQ.codeSnippet}</code>
              </pre>
            )}

            {/* Answer Controls */}
            {(currentQ.type === 'single_mcq' || currentQ.type === 'multi_mcq') && (
              <div className="space-y-3">
                {currentQ.options.map((opt) => {
                  const selected = currentAns.selectedOptionIds.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-3.5 p-4 rounded-xl border cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#DCEBFA]/55 border-[#3776B5] text-[#213B58]'
                          : 'bg-white border-[#D9E4F0] hover:bg-[#F5F8FC] text-[#213B58]'
                      }`}
                    >
                      <input
                        type={currentQ.type === 'single_mcq' ? 'radio' : 'checkbox'}
                        name={`q-${currentQ.id}`}
                        checked={selected}
                        onChange={() => {
                          if (currentQ.type === 'single_mcq') {
                            updateAnswer(currentQ.id, { selectedOptionIds: [opt.id] });
                          } else {
                            const next = selected
                              ? currentAns.selectedOptionIds.filter((id) => id !== opt.id)
                              : [...currentAns.selectedOptionIds, opt.id];
                            updateAnswer(currentQ.id, { selectedOptionIds: next });
                          }
                        }}
                        className="mt-1 accent-[#3776B5]"
                      />
                      <span className="text-xs font-mono font-semibold text-[#3776B5] mt-0.5 shrink-0 w-5">
                        {opt.label}.
                      </span>
                      <span className="text-sm lg:text-[15px] leading-relaxed">{opt.content}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {currentQ.type === 'true_false' && (
              <div className="grid sm:grid-cols-2 gap-3 max-w-md">
                {[true, false].map((val) => {
                  const selected = currentAns.booleanAnswer === val;
                  return (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => updateAnswer(currentQ.id, { booleanAnswer: val })}
                      className={`p-4 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#DCEBFA]/60 border-[#3776B5] text-[#213B58]'
                          : 'bg-white border-[#D9E4F0] text-[#556C86] hover:bg-[#F5F8FC]'
                      }`}
                    >
                      {val ? 'True' : 'False'}
                    </button>
                  );
                })}
              </div>
            )}

            {currentQ.type === 'short_answer' && (
              <div className="space-y-2">
                <textarea
                  rows={6}
                  value={currentAns.textAnswer || ''}
                  onChange={(e) =>
                    updateAnswer(currentQ.id, { textAnswer: e.target.value }, 600)
                  }
                  placeholder="Write your response clearly. Autosave updates shortly after you pause typing."
                  className="w-full p-4 rounded-xl border border-[#D9E4F0] text-sm leading-relaxed text-[#213B58] bg-white focus:border-[#3776B5]"
                />
                <p className="text-xs text-[#556C86] tabular-nums">
                  {(currentAns.textAnswer || '').length} / 4000 characters
                </p>
              </div>
            )}
          </div>

          {/* Bottom Navigation Bar */}
          <div className="pt-4 border-t border-[#EBF1F7] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={!isRecordAnswered(currentAns)}
              onClick={() =>
                updateAnswer(currentQ.id, {
                  selectedOptionIds: [],
                  booleanAnswer: null,
                  textAnswer: '',
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#556C86] hover:text-[#213B58] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear Selection
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#213B58] bg-white border border-[#D9E4F0] hover:bg-[#F5F8FC] rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>
              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSubmitModalOpen(true)}
                  className="px-5 py-2 text-sm font-medium text-[#213B58] bg-[#F1C46B] hover:bg-[#e5b85f] rounded-lg cursor-pointer"
                >
                  Review & Submit
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Right Question Navigator Panel */}
        <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-[#D9E4F0] rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#213B58]">Question Navigator</h2>
            <p className="text-xs text-[#556C86] mt-0.5 tabular-nums">
              {answeredCount} answered · {unansweredCount} remaining · {markedCount} marked
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const rec = answers[q.id];
              const answered = isRecordAnswered(rec);
              const marked = Boolean(rec?.markedForReview);
              const isCurrent = idx === currentIndex;

              let style = 'bg-white border-[#D9E4F0] text-[#556C86] hover:bg-[#F5F8FC]';
              if (marked) {
                style = 'bg-[#FDF5E2] border-[#F1C46B] text-[#7A520B] font-semibold';
              } else if (answered) {
                style = 'bg-[#DCEBFA] border-[#9CC2E7] text-[#213B58] font-semibold';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  aria-label={`Question ${idx + 1}${answered ? ', answered' : ', unanswered'}${marked ? ', marked for review' : ''}`}
                  className={`h-10 rounded-lg border text-xs tabular-nums transition-colors cursor-pointer ${style} ${
                    isCurrent ? 'ring-2 ring-[#3776B5] ring-offset-1' : ''
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="pt-4 border-t border-[#EBF1F7] space-y-2 text-xs text-[#556C86]">
            <div className="flex items-center justify-between">
              <span>Answered</span>
              <span className="font-mono font-medium text-[#213B58] tabular-nums">{answeredCount}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Unanswered</span>
              <span className="font-mono font-medium text-[#213B58] tabular-nums">{unansweredCount}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Marked for review</span>
              <span className="font-mono font-medium text-[#7A520B] tabular-nums">{markedCount}</span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#EBF1F7] text-[11px] text-[#768BA3]">
            Shortcuts: Left / Right arrow keys navigate · M flags for review.
          </div>

          <button
            type="button"
            onClick={onExit}
            className="w-full py-2 text-xs font-medium text-[#556C86] hover:text-[#213B58] border border-[#D9E4F0] rounded-lg cursor-pointer"
          >
            Pause & Exit (Timer Continues)
          </button>
        </aside>
      </div>

      {/* Confirm Submission Modal */}
      {submitModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#213B58]/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-[#D9E4F0] p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[#213B58]">Submit Examination?</h2>
              <p className="text-sm text-[#556C86] mt-1">
                Once submitted, your answers are finalized and evaluated on the server.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 py-3 border-y border-[#D9E4F0] text-center tabular-nums">
              <div>
                <p className="text-xl font-semibold text-[#3776B5]">{answeredCount}</p>
                <p className="text-xs text-[#556C86]">Answered</p>
              </div>
              <div>
                <p className="text-xl font-semibold text-[#213B58]">{unansweredCount}</p>
                <p className="text-xs text-[#556C86]">Unanswered</p>
              </div>
              <div>
                <p className="text-xl font-semibold text-[#8C6213]">{markedCount}</p>
                <p className="text-xs text-[#556C86]">Marked</p>
              </div>
            </div>

            {unansweredCount > 0 && (
              <p className="text-xs text-[#7A520B] bg-[#FDF5E2] border border-[#F1C46B]/70 p-3 rounded-lg">
                You still have {unansweredCount} unanswered question{unansweredCount === 1 ? '' : 's'}. You can go back to review them or submit now.
              </p>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSubmitModalOpen(false)}
                className="px-4 py-2 text-sm text-[#556C86] border border-[#D9E4F0] rounded-lg cursor-pointer"
              >
                Return to Exam
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void performSubmit()}
                className="px-5 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
