import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { apiRequest, downloadAuthenticatedCsv } from '../lib/api.ts';
import type { AnalyticsPayload, ResultRow } from '../types.ts';

interface ReportingViewProps {
  mode: 'overview' | 'reports';
  onViewResult: (attemptId: number) => void;
}

export function ReportingView({ mode, onViewResult }: ReportingViewProps) {
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [results, setResults] = useState<ResultRow[]>([]);
  const [examFilter, setExamFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiRequest<AnalyticsPayload>('/api/analytics/overview'),
      apiRequest<{ results: ResultRow[] }>('/api/results'),
    ])
      .then(([a, r]) => {
        setAnalytics(a);
        setResults(r.results);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load analytics.'))
      .finally(() => setLoading(false));
  }, []);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAuthenticatedCsv('/api/results/export.csv', 'examify-results.csv');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-[#556C86]">Loading institutional analytics...</div>;
  }

  if (error && !analytics) {
    return (
      <div className="p-6 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
        {error}
      </div>
    );
  }

  const kpis = analytics?.kpis;
  const filteredResults = results.filter((r) => {
    if (examFilter && String(r.examId) !== examFilter) return false;
    if (statusFilter === 'passed' && (!r.passed || r.pendingReviewCount > 0)) return false;
    if (statusFilter === 'failed' && (r.passed || r.pendingReviewCount > 0)) return false;
    if (statusFilter === 'pending' && r.pendingReviewCount === 0) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">
            {mode === 'overview' ? 'Institution Analytics Overview' : 'Results & Analytical Reports'}
          </h1>
          <p className="text-sm text-[#556C86] mt-1">
            Scoped strictly to your institution’s candidates, exams, and versioned snapshots.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#213B58] bg-white border border-[#D9E4F0] hover:bg-[#DCEBFA]/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <Download className="w-4 h-4 text-[#3776B5]" />
          {exporting ? 'Exporting...' : 'Export CSV'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#D9E4F0] rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x divide-[#D9E4F0] tabular-nums">
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#213B58]">{kpis?.avgScore ?? 0}%</p>
          <p className="text-xs text-[#556C86] mt-1">Average Score</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#3776B5]">{kpis?.passRate ?? 0}%</p>
          <p className="text-xs text-[#556C86] mt-1">Pass Rate</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#213B58]">{kpis?.completionRate ?? 0}%</p>
          <p className="text-xs text-[#556C86] mt-1">Completion Rate</p>
        </div>
        <div className="p-5">
          <p className="text-2xl font-semibold text-[#8C6213]">{kpis?.pendingReviews ?? 0}</p>
          <p className="text-xs text-[#556C86] mt-1">Pending Manual Reviews</p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#D9E4F0] rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#213B58]">Topic-wise Accuracy (%)</h2>
            <p className="text-xs text-[#556C86] mt-0.5">Percentage of correct answers across assessed topics</p>
          </div>
          <div className="h-64 w-full">
            {analytics?.topicStats && analytics.topicStats.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.topicStats} margin={{ top: 8, right: 12, left: -12, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EBF1F7" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#556C86' }}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                    height={54}
                  />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#556C86' }} />
                  <Tooltip
                    formatter={(value: unknown) => [`${String(value)}%`, 'Accuracy']}
                    contentStyle={{ borderRadius: '8px', borderColor: '#D9E4F0', fontSize: '12px' }}
                  />
                  <Bar dataKey="accuracy" fill="#3776B5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[#556C86]">
                Accuracy statistics appear after candidates submit attempts.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#D9E4F0] rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#213B58]">Question Difficulty Analysis</h2>
            <p className="text-xs text-[#556C86] mt-0.5">Accuracy by difficulty tier across completed attempts</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.difficultyStats || []} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EBF1F7" vertical={false} />
                <XAxis dataKey="difficulty" tick={{ fontSize: 12, fill: '#556C86' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#556C86' }} />
                <Tooltip
                  formatter={(value: unknown) => [`${String(value)}%`, 'Accuracy']}
                  contentStyle={{ borderRadius: '8px', borderColor: '#D9E4F0', fontSize: '12px' }}
                />
                <Bar dataKey="accuracy" fill="#639AD0" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Candidate Results Table */}
      <div className="bg-white border border-[#D9E4F0] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D9E4F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#213B58]">Candidate Results Ledger</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value)}
              aria-label="Filter results by exam"
              className="px-3 py-1.5 text-xs border border-[#D9E4F0] rounded-lg bg-white"
            >
              <option value="">All exams</option>
              {(analytics?.examSummary || []).map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.title}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter results by outcome"
              className="px-3 py-1.5 text-xs border border-[#D9E4F0] rounded-lg bg-white"
            >
              <option value="">All statuses</option>
              <option value="passed">Passed</option>
              <option value="failed">Did not pass</option>
              <option value="pending">Pending review</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#F5F8FC] border-b border-[#D9E4F0] text-xs font-medium text-[#556C86]">
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Exam</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Score</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Percent</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap">Visibility</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBF1F7]">
              {filteredResults.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-[#556C86]">
                    No results match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredResults.map((row) => (
                  <tr key={row.resultId} className="hover:bg-[#F5F8FC]/60">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-[#213B58]">{row.candidateName}</p>
                      <p className="text-xs text-[#556C86]">{row.studentCode || row.candidateEmail}</p>
                    </td>
                    <td className="py-3 px-4 text-[#556C86] max-w-xs truncate">{row.examTitle}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#213B58] whitespace-nowrap">
                      {row.obtainedMarks} / {row.totalMarks}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#213B58] whitespace-nowrap">
                      {row.percentage}%
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                      {row.pendingReviewCount > 0 ? (
                        <span className="text-[#8C6213]">Needs review</span>
                      ) : row.passed ? (
                        <span className="text-[#067647]">Pass</span>
                      ) : (
                        <span className="text-[#B42318]">Fail</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-[#556C86]">
                      {row.isPublished ? 'Published' : 'Private'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewResult(row.attemptId)}
                        className="text-xs font-medium text-[#3776B5] hover:underline cursor-pointer"
                      >
                        Inspect
                      </button>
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
