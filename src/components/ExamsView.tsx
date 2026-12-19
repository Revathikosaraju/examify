import { useCallback, useEffect, useState } from 'react';
import { Clock, Lock, Play, Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { ExamSummary, SessionProfile, Subject } from '../types.ts';
import { ExamWizardModal } from './ExamWizardModal.tsx';

interface ExamsViewProps {
  profile: SessionProfile;
  subjects: Subject[];
  onStartAttempt: (examId: number) => Promise<void>;
  onOpenAttempt: (attemptId: number) => void;
  onViewResult: (attemptId: number) => void;
}

export function ExamsView({
  profile,
  subjects,
  onStartAttempt,
  onOpenAttempt,
  onViewResult,
}: ExamsViewProps) {
  const isStaff = profile.role === 'admin' || profile.role === 'examiner';
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [selectedExam, setSelectedExam] = useState<ExamSummary | null>(null);
  const [starting, setStarting] = useState(false);

  const loadExams = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ exams: ExamSummary[] }>('/api/exams');
      setExams(data.exams);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load examinations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  const handlePublish = async (examId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/exams/${examId}/publish`, { method: 'POST' });
      setNotice('Exam published with a locked version snapshot.');
      await loadExams();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish exam.');
    }
  };

  const handleCloseExam = async (examId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/exams/${examId}/close`, { method: 'POST' });
      setNotice('Exam closed for new attempts.');
      await loadExams();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to close exam.');
    }
  };

  const handlePublishResults = async (examId: number) => {
    setError(null);
    try {
      const res = await apiRequest<{ publishedCount: number }>(`/api/exams/${examId}/publish-results`, {
        method: 'POST',
      });
      setNotice(`Published ${res.publishedCount} candidate result(s) and sent notifications.`);
      await loadExams();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Complete pending manual reviews before publishing.');
    }
  };

  const confirmStart = async (exam: ExamSummary) => {
    setStarting(true);
    setError(null);
    try {
      await onStartAttempt(exam.id);
      setSelectedExam(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start exam.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">
            {isStaff ? 'Exams & Schedules' : 'Available Exams'}
          </h1>
          <p className="text-sm text-[#556C86] mt-1">
            {isStaff
              ? 'Publish versioned exams, monitor candidate attempts, and release finalized results.'
              : 'Read instructions carefully before starting. Active sessions resume automatically across refreshes.'}
          </p>
        </div>
        {isStaff && (
          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Exam
          </button>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-lg bg-[#DCEBFA]/70 border border-[#B8D4F0] text-sm text-[#213B58] flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs text-[#3776B5] cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-52 rounded-xl bg-white border border-[#D9E4F0] animate-pulse" />
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="p-12 text-center rounded-xl bg-white border border-[#D9E4F0]">
          <p className="text-sm text-[#556C86]">No exams are currently available.</p>
          {isStaff && (
            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#3776B5] rounded-lg cursor-pointer"
            >
              Create First Exam
            </button>
          )}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {exams.map((exam) => (
            <article
              key={exam.id}
              className="flex flex-col p-6 rounded-xl bg-white border border-[#D9E4F0]"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-[#556C86] mb-2">
                <span className="truncate">{exam.subjectName}</span>
                <span className="font-medium shrink-0">
                  {exam.status === 'published'
                    ? 'Published'
                    : exam.status === 'closed'
                      ? 'Closed'
                      : 'Draft'}
                </span>
              </div>

              <h2 className="text-base font-semibold text-[#213B58] leading-snug">
                {exam.title}
              </h2>
              <p className="mt-2 text-sm text-[#556C86] line-clamp-2 flex-1">
                {exam.description}
              </p>

              <div className="mt-4 pt-4 border-t border-[#EBF1F7] space-y-1.5 text-xs text-[#556C86] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {exam.durationMinutes} min · {exam.questionCount} questions
                  </span>
                  <span className="font-medium text-[#213B58]">{exam.totalMarks} marks</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Pass: {exam.passingMarks} marks</span>
                  <span>
                    {exam.negativeMarkingEnabled
                      ? `-${exam.negativeMarkingPerWrong} negative`
                      : 'No negative'}
                  </span>
                </div>
                {isStaff && exam.isLockedByAttempts && (
                  <p className="inline-flex items-center gap-1 text-[#8C6213] pt-1">
                    <Lock className="w-3 h-3" />
                    Version v{exam.currentVersionNumber} locked ({exam.attemptCount} attempts)
                  </p>
                )}
              </div>

              {/* Actions */}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {isStaff ? (
                  <>
                    {exam.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => handlePublish(exam.id)}
                        className="flex-1 px-3 py-2 text-xs font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer"
                      >
                        Publish Snapshot
                      </button>
                    )}
                    {exam.status === 'published' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePublishResults(exam.id)}
                          className="flex-1 px-3 py-2 text-xs font-medium text-[#213B58] bg-[#DCEBFA]/70 hover:bg-[#DCEBFA] rounded-lg cursor-pointer"
                        >
                          Publish Results
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCloseExam(exam.id)}
                          className="px-3 py-2 text-xs font-medium text-[#556C86] border border-[#D9E4F0] hover:bg-[#F5F8FC] rounded-lg cursor-pointer"
                        >
                          Close
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {exam.activeAttemptId ? (
                      <button
                        type="button"
                        onClick={() => onOpenAttempt(exam.activeAttemptId!)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-[#213B58] bg-[#F1C46B] hover:bg-[#e5b85f] rounded-lg cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        Resume Attempt
                      </button>
                    ) : exam.myAttemptsUsed < exam.maxAttempts ? (
                      <button
                        type="button"
                        onClick={() => setSelectedExam(exam)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer"
                      >
                        Start Exam
                      </button>
                    ) : (
                      <span className="flex-1 text-center py-2 text-xs text-[#556C86] border border-[#D9E4F0] rounded-lg">
                        Attempt limit reached ({exam.maxAttempts})
                      </span>
                    )}
                    {exam.latestCompletedAttemptId && (
                      <button
                        type="button"
                        onClick={() => onViewResult(exam.latestCompletedAttemptId!)}
                        className="px-3 py-2.5 text-xs font-medium text-[#3776B5] bg-[#DCEBFA]/60 hover:bg-[#DCEBFA] rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        {exam.latestResultPublished ? `${exam.latestPercentage}%` : 'Status'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Pre-Exam Instructions Modal */}
      {selectedExam && (
        <div className="fixed inset-0 z-50 bg-[#213B58]/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white rounded-xl border border-[#D9E4F0] p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#3776B5]">Exam Instructions</p>
                <h2 className="text-xl font-semibold text-[#213B58] mt-1">{selectedExam.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedExam(null)}
                className="text-[#556C86] hover:text-[#213B58] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 py-3 border-y border-[#D9E4F0] text-center tabular-nums">
              <div>
                <p className="text-lg font-semibold text-[#213B58]">{selectedExam.durationMinutes}m</p>
                <p className="text-xs text-[#556C86]">Duration</p>
              </div>
              <div>
                <p className="text-lg font-semibold text-[#213B58]">{selectedExam.questionCount}</p>
                <p className="text-xs text-[#556C86]">Questions</p>
              </div>
              <div>
                <p className="text-lg font-semibold text-[#213B58]">{selectedExam.totalMarks}</p>
                <p className="text-xs text-[#556C86]">Total Marks</p>
              </div>
            </div>

            <p className="text-sm text-[#556C86] leading-relaxed">
              {selectedExam.instructions}
            </p>

            <ul className="text-xs text-[#556C86] space-y-1.5 bg-[#F5F8FC] p-3.5 rounded-lg border border-[#D9E4F0]">
              <li>· Attempts used: {selectedExam.myAttemptsUsed} of {selectedExam.maxAttempts}</li>
              <li>· Passing threshold: {selectedExam.passingMarks} marks</li>
              <li>· Timer runs on the server and does not reset if you refresh or reopen the browser.</li>
              <li>· Late answers sent after expiration are automatically rejected.</li>
            </ul>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setSelectedExam(null)}
                className="px-4 py-2 text-sm text-[#556C86] border border-[#D9E4F0] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={() => confirmStart(selectedExam)}
                className="px-5 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {starting ? 'Starting...' : 'Begin Timed Attempt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {wizardOpen && (
        <ExamWizardModal
          subjects={subjects}
          onClose={() => setWizardOpen(false)}
          onCreated={loadExams}
        />
      )}
    </div>
  );
}
