import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { PendingReviewItem } from '../types.ts';

export function ReviewsView() {
  const [items, setItems] = useState<PendingReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [marksMap, setMarksMap] = useState<Record<string, string>>({});
  const [feedbackMap, setFeedbackMap] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ pending: PendingReviewItem[] }>('/api/reviews/pending');
      setItems(data.pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load pending reviews.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  const submitGrade = async (attemptId: number, questionId: number, maxMarks: number) => {
    const key = `${attemptId}-${questionId}`;
    const awarded = Number(marksMap[key] ?? 0);
    if (Number.isNaN(awarded) || awarded < 0 || awarded > maxMarks) {
      setError(`Awarded marks must be between 0 and ${maxMarks}.`);
      return;
    }

    setSavingKey(key);
    setError(null);
    try {
      await apiRequest(`/api/reviews/${attemptId}`, {
        method: 'POST',
        body: JSON.stringify({
          questionId,
          awardedMarks: awarded,
          feedback: feedbackMap[key] || '',
        }),
      });
      setNotice('Short-answer grade saved and candidate score recalculated on the server.');
      await loadPending();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save manual review.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">Manual Evaluation Queue</h1>
        <p className="text-sm text-[#556C86] mt-1">
          Grade written short-answer submissions against the server rubric before publishing exam results.
        </p>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-lg bg-[#DCEBFA]/70 border border-[#B8D4F0] text-sm text-[#213B58]">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-[#556C86]">Loading submissions...</div>
      ) : items.length === 0 ? (
        <div className="p-12 text-center bg-white border border-[#D9E4F0] rounded-xl space-y-2">
          <CheckCircle2 className="w-8 h-8 text-[#3776B5] mx-auto" />
          <p className="text-sm font-medium text-[#213B58]">All caught up</p>
          <p className="text-xs text-[#556C86]">No written answers are currently waiting for manual grading.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {items.map((item) => (
            <article key={item.attemptId} className="bg-white border border-[#D9E4F0] rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EBF1F7]">
                <div>
                  <h2 className="text-base font-semibold text-[#213B58]">{item.candidateName}</h2>
                  <p className="text-xs text-[#556C86]">
                    {item.examTitle} · {item.candidateEmail}
                  </p>
                </div>
                <span className="text-xs font-medium text-[#8C6213]">
                  {item.questions.length} question{item.questions.length === 1 ? '' : 's'} to grade
                </span>
              </div>

              <div className="space-y-5">
                {item.questions.map((q) => {
                  const k = `${item.attemptId}-${q.questionId}`;
                  return (
                    <div key={k} className="space-y-3 p-4 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0]">
                      <div className="flex items-start justify-between gap-4">
                        <p className="text-sm font-medium text-[#213B58]">{q.prompt}</p>
                        <span className="text-xs font-mono font-medium text-[#3776B5] whitespace-nowrap shrink-0 tabular-nums">
                          Max {q.maxMarks}
                        </span>
                      </div>

                      <div className="p-3 rounded-lg bg-white border border-[#D9E4F0]">
                        <p className="text-[11px] font-medium text-[#556C86] mb-1">Candidate Answer</p>
                        <p className="text-sm text-[#213B58] whitespace-pre-wrap">{q.candidateAnswer}</p>
                      </div>

                      {(q.expectedShortAnswer || q.rubric) && (
                        <div className="text-xs text-[#556C86] space-y-1">
                          {q.expectedShortAnswer && (
                            <p><strong className="text-[#213B58]">Reference answer:</strong> {q.expectedShortAnswer}</p>
                          )}
                          {q.rubric && (
                            <p><strong className="text-[#213B58]">Rubric:</strong> {q.rubric}</p>
                          )}
                        </div>
                      )}

                      <div className="grid sm:grid-cols-12 gap-3 pt-2">
                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium text-[#556C86] mb-1">
                            Marks (0–{q.maxMarks})
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={q.maxMarks}
                            step="0.5"
                            value={marksMap[k] ?? ''}
                            onChange={(e) => setMarksMap((p) => ({ ...p, [k]: e.target.value }))}
                            className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-6">
                          <label className="block text-xs font-medium text-[#556C86] mb-1">Feedback</label>
                          <input
                            value={feedbackMap[k] ?? ''}
                            onChange={(e) => setFeedbackMap((p) => ({ ...p, [k]: e.target.value }))}
                            placeholder="Optional concise rationale for candidate..."
                            className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white"
                          />
                        </div>
                        <div className="sm:col-span-3 flex items-end">
                          <button
                            type="button"
                            disabled={savingKey === k}
                            onClick={() => void submitGrade(item.attemptId, q.questionId, q.maxMarks)}
                            className="w-full py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer disabled:opacity-60"
                          >
                            {savingKey === k ? 'Saving...' : 'Save Grade'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
