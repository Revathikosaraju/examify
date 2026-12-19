import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface MyAttemptRow {
  attemptId: number;
  examId: number;
  examTitle: string;
  attemptNumber: number;
  attemptStatus: string;
  startedAt: string;
  submittedAt: string | null;
  totalMarks: number | null;
  obtainedMarks: number | null;
  percentage: number | null;
  passed: boolean | null;
  isPublished: boolean | null;
  evaluationStatus: string | null;
}

interface CandidateResultsViewProps {
  onOpenAttempt: (attemptId: number) => void;
  onViewResult: (attemptId: number) => void;
  onBrowseExams: () => void;
}

export function CandidateResultsView({
  onOpenAttempt,
  onViewResult,
  onBrowseExams,
}: CandidateResultsViewProps) {
  const [rows, setRows] = useState<MyAttemptRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ attempts: MyAttemptRow[] }>('/api/my-results')
      .then((d) => setRows(d.attempts))
      .finally(() => setLoading(false));
  }, []);

  const publishedRows = rows.filter((r) => r.isPublished && r.percentage !== null);
  const avgScore = publishedRows.length
    ? Math.round((publishedRows.reduce((s, r) => s + (r.percentage || 0), 0) / publishedRows.length) * 10) / 10
    : 0;
  const passedCount = publishedRows.filter((r) => r.passed).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">My Attempts & Scores</h1>
          <p className="text-sm text-[#556C86] mt-1">
            Resume active examinations or inspect published score breakdowns.
          </p>
        </div>
        <button
          type="button"
          onClick={onBrowseExams}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          Browse Exams
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-3 border border-[#D9E4F0] rounded-xl bg-white divide-x divide-[#D9E4F0] tabular-nums">
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#213B58]">{rows.length}</p>
          <p className="text-xs text-[#556C86] mt-1">Total Attempts</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#3776B5]">{avgScore}%</p>
          <p className="text-xs text-[#556C86] mt-1">Average Published Score</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#067647]">{passedCount}</p>
          <p className="text-xs text-[#556C86] mt-1">Assessments Passed</p>
        </div>
      </div>

      <div className="bg-white border border-[#D9E4F0] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#F5F8FC] border-b border-[#D9E4F0] text-xs font-medium text-[#556C86]">
                <th className="py-3 px-4">Examination</th>
                <th className="py-3 px-4 whitespace-nowrap">Attempt</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Score</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBF1F7]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-[#556C86]">Loading attempts...</td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-[#556C86]">
                    You haven’t started any exams yet. Visit Available Exams to begin a practice or assigned session.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.attemptId} className="hover:bg-[#F5F8FC]/60">
                    <td className="py-3.5 px-4 font-medium text-[#213B58]">{r.examTitle}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#556C86] tabular-nums">#{r.attemptNumber}</td>
                    <td className="py-3.5 px-4 text-xs text-[#556C86] whitespace-nowrap">
                      {r.attemptStatus === 'in_progress'
                        ? 'In Progress'
                        : r.isPublished
                          ? r.passed
                            ? 'Passed'
                            : 'Did not pass'
                          : 'Awaiting release'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#213B58] whitespace-nowrap">
                      {r.isPublished && r.obtainedMarks !== null
                        ? `${r.obtainedMarks} / ${r.totalMarks} (${r.percentage}%)`
                        : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {r.attemptStatus === 'in_progress' ? (
                        <button
                          type="button"
                          onClick={() => onOpenAttempt(r.attemptId)}
                          className="text-xs font-medium text-[#3776B5] hover:underline cursor-pointer"
                        >
                          Resume
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onViewResult(r.attemptId)}
                          className="text-xs font-medium text-[#3776B5] hover:underline cursor-pointer"
                        >
                          {r.isPublished ? 'View Report' : 'Check Status'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
