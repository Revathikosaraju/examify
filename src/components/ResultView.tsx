import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { CandidateResultPayload } from '../types.ts';

interface ResultViewProps {
  attemptId: number;
  onBack: () => void;
}

export function ResultView({ attemptId, onBack }: ResultViewProps) {
  const [data, setData] = useState<CandidateResultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiRequest<CandidateResultPayload>(`/api/attempts/${attemptId}/result`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load result.'))
      .finally(() => setLoading(false));
  }, [attemptId]);

  if (loading) {
    return <div className="py-12 text-center text-sm text-[#556C86]">Loading evaluation report...</div>;
  }

  if (error || !data) {
    return (
      <div className="p-8 bg-white border border-[#D9E4F0] rounded-xl text-center space-y-4">
        <p className="text-sm text-[#B42318]">{error || 'Result not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] rounded-lg cursor-pointer"
        >
          Back
        </button>
      </div>
    );
  }

  if (!data.published || !data.result) {
    return (
      <div className="max-w-xl mx-auto p-8 bg-white border border-[#D9E4F0] rounded-xl text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-[#DCEBFA] text-[#3776B5] flex items-center justify-center mx-auto">
          <Clock className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-semibold text-[#213B58]">Submission Received</h1>
        <p className="text-sm font-medium text-[#213B58]">{data.examTitle}</p>
        <p className="text-sm text-[#556C86] leading-relaxed">{data.message}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-2 px-5 py-2.5 text-sm font-medium text-white bg-[#3776B5] rounded-lg cursor-pointer"
        >
          Back to Exams
        </button>
      </div>
    );
  }

  const r = data.result;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3776B5] hover:underline mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">{data.examTitle}</h1>
          <p className="text-sm text-[#556C86] mt-0.5">
            Evaluation report · Submitted{' '}
            {data.submittedAt ? new Date(data.submittedAt).toLocaleString() : 'recently'}
          </p>
        </div>

        <div
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-semibold shrink-0 ${
            r.pendingReviewCount > 0
              ? 'bg-[#FDF5E2] border-[#F1C46B] text-[#7A520B]'
              : r.passed
                ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#067647]'
                : 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
          }`}
        >
          {r.pendingReviewCount > 0 ? (
            <Clock className="w-4 h-4" />
          ) : r.passed ? (
            <CheckCircle2 className="w-4 h-4" />
          ) : (
            <XCircle className="w-4 h-4" />
          )}
          {r.pendingReviewCount > 0
            ? 'Pending Manual Review'
            : r.passed
              ? 'Passed'
              : 'Did Not Pass'}
        </div>
      </div>

      {/* Summary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-6 border border-[#D9E4F0] rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#D9E4F0] tabular-nums">
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#213B58]">{r.obtainedMarks} / {r.totalMarks}</p>
          <p className="text-xs text-[#556C86] mt-1">Obtained / Total</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#3776B5]">{r.percentage}%</p>
          <p className="text-xs text-[#556C86] mt-1">Percentage</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#067647]">{r.correctCount}</p>
          <p className="text-xs text-[#556C86] mt-1">Correct</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#B42318]">{r.incorrectCount}</p>
          <p className="text-xs text-[#556C86] mt-1">Incorrect</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#556C86]">{r.unansweredCount}</p>
          <p className="text-xs text-[#556C86] mt-1">Unanswered</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#213B58]">{data.passingMarks ?? 0}</p>
          <p className="text-xs text-[#556C86] mt-1">Passing Marks</p>
        </div>
      </div>

      {/* Question-by-Question Review */}
      {data.breakdown && data.breakdown.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-[#213B58]">Question Breakdown</h2>
          {data.breakdown.map((q, idx) => (
            <article key={q.questionId} className="p-5 lg:p-6 bg-white border border-[#D9E4F0] rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#556C86]">
                  Q{idx + 1} · {q.subjectName} · {q.topicName || 'General'} · {q.difficulty}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {q.outcome === 'correct'
                    ? `Correct (${q.marksAwarded >= 0 ? '+' : ''}${q.marksAwarded} / ${q.maxMarks})`
                    : q.outcome === 'incorrect'
                      ? `Incorrect (${q.marksAwarded} / ${q.maxMarks})`
                      : q.outcome === 'manually_graded'
                        ? `Reviewed (${q.marksAwarded} / ${q.maxMarks})`
                        : q.outcome === 'pending_review'
                          ? 'Awaiting Review'
                          : `Unanswered (0 / ${q.maxMarks})`}
                </span>
              </div>

              <p className="text-sm lg:text-base font-medium text-[#213B58]">{q.prompt}</p>
              {q.codeSnippet && (
                <pre className="p-3 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0] text-xs font-mono overflow-x-auto">
                  <code>{q.codeSnippet}</code>
                </pre>
              )}

              {(q.type === 'single_mcq' || q.type === 'multi_mcq') && (
                <ul className="space-y-1.5 text-sm">
                  {q.options.map((opt) => {
                    const picked = q.selectedOptionIds.includes(opt.id);
                    const isRight = q.correctOptionIds?.includes(opt.id);
                    return (
                      <li
                        key={opt.id}
                        className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-3 ${
                          isRight
                            ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#067647]'
                            : picked
                              ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                              : 'bg-[#F5F8FC]/60 border-[#EBF1F7] text-[#556C86]'
                        }`}
                      >
                        <span>
                          <strong className="font-mono mr-2">{opt.label}.</strong>
                          {opt.content}
                        </span>
                        <span className="text-xs font-medium shrink-0">
                          {isRight && picked
                            ? 'Your choice (Correct)'
                            : isRight
                              ? 'Correct answer'
                              : picked
                                ? 'Your choice'
                                : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {q.type === 'true_false' && (
                <div className="text-sm text-[#556C86] flex flex-wrap gap-4">
                  <span>
                    Your answer: <strong className="text-[#213B58]">{q.booleanAnswer === null ? 'None' : String(q.booleanAnswer)}</strong>
                  </span>
                  {q.correctBoolean !== undefined && q.correctBoolean !== null && (
                    <span>
                      Correct answer: <strong className="text-[#067647]">{String(q.correctBoolean)}</strong>
                    </span>
                  )}
                </div>
              )}

              {q.type === 'short_answer' && (
                <div className="space-y-2 text-sm">
                  <div className="p-3 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0]">
                    <p className="text-xs font-medium text-[#556C86] mb-1">Candidate Response</p>
                    <p className="text-[#213B58]">{q.textAnswer || 'No response submitted.'}</p>
                  </div>
                  {q.manualFeedback && (
                    <div className="p-3 rounded-lg bg-[#DCEBFA]/45 border border-[#B8D4F0]">
                      <p className="text-xs font-medium text-[#3776B5] mb-1">Examiner Feedback</p>
                      <p className="text-[#213B58]">{q.manualFeedback}</p>
                    </div>
                  )}
                </div>
              )}

              {q.explanation && (
                <p className="text-xs text-[#556C86] pt-2 border-t border-[#EBF1F7] leading-relaxed">
                  <strong className="text-[#213B58]">Explanation:</strong> {q.explanation}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
