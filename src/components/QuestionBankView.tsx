import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { BankQuestion, Subject, Topic } from '../types.ts';

interface QuestionBankViewProps {
  subjects: Subject[];
  topics: Topic[];
  onRefreshSubjects: () => Promise<void>;
}

const TYPE_LABELS: Record<BankQuestion['type'], string> = {
  single_mcq: 'Single MCQ',
  multi_mcq: 'Multiple MCQ',
  true_false: 'True / False',
  short_answer: 'Short Answer',
};

export function QuestionBankView({ subjects, topics, onRefreshSubjects }: QuestionBankViewProps) {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<BankQuestion | null>(null);
  const [saving, setSaving] = useState(false);

  // Subject quick-add
  const [newSubjOpen, setNewSubjOpen] = useState(false);
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjCode, setNewSubjCode] = useState('');

  // Form state
  const [fSubjectId, setFSubjectId] = useState<number>(subjects[0]?.id || 0);
  const [fTopicId, setFTopicId] = useState<string>('');
  const [fType, setFType] = useState<BankQuestion['type']>('single_mcq');
  const [fPrompt, setFPrompt] = useState('');
  const [fCode, setFCode] = useState('');
  const [fDifficulty, setFDifficulty] = useState<BankQuestion['difficulty']>('medium');
  const [fMarks, setFMarks] = useState('1');
  const [fNegMarks, setFNegMarks] = useState('0.25');
  const [fStatus, setFStatus] = useState<'draft' | 'published'>('published');
  const [fOptions, setFOptions] = useState<{ content: string; isCorrect: boolean }[]>([
    { content: '', isCorrect: true },
    { content: '', isCorrect: false },
    { content: '', isCorrect: false },
    { content: '', isCorrect: false },
  ]);
  const [fCorrectBool, setFCorrectBool] = useState(true);
  const [fExpected, setFExpected] = useState('');
  const [fRubric, setFRubric] = useState('');
  const [fExplanation, setFExplanation] = useState('');

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (subjectId) params.set('subjectId', subjectId);
      if (typeFilter) params.set('type', typeFilter);
      if (difficultyFilter) params.set('difficulty', difficultyFilter);
      if (statusFilter) params.set('status', statusFilter);
      const data = await apiRequest<{ questions: BankQuestion[] }>(`/api/questions?${params.toString()}`);
      setQuestions(data.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load question bank.');
    } finally {
      setLoading(false);
    }
  }, [search, subjectId, typeFilter, difficultyFilter, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadQuestions();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadQuestions]);

  const openCreateModal = () => {
    setEditingQuestion(null);
    setFSubjectId(subjects[0]?.id || 0);
    setFTopicId('');
    setFType('single_mcq');
    setFPrompt('');
    setFCode('');
    setFDifficulty('medium');
    setFMarks('1');
    setFNegMarks('0.25');
    setFStatus('published');
    setFOptions([
      { content: '', isCorrect: true },
      { content: '', isCorrect: false },
      { content: '', isCorrect: false },
      { content: '', isCorrect: false },
    ]);
    setFCorrectBool(true);
    setFExpected('');
    setFRubric('');
    setFExplanation('');
    setModalOpen(true);
  };

  const openEditModal = (q: BankQuestion) => {
    setEditingQuestion(q);
    setFSubjectId(q.subjectId);
    setFTopicId(q.topicId ? String(q.topicId) : '');
    setFType(q.type);
    setFPrompt(q.prompt);
    setFCode(q.codeSnippet || '');
    setFDifficulty(q.difficulty);
    setFMarks(String(q.marks));
    setFNegMarks(String(q.negativeMarks));
    setFStatus(q.status);
    const correctIds = new Set(q.answerKey?.correctOptionIds || []);
    setFOptions(
      q.options.length > 0
        ? q.options.map((o) => ({ content: o.content, isCorrect: correctIds.has(o.id) }))
        : [
            { content: '', isCorrect: true },
            { content: '', isCorrect: false },
          ],
    );
    setFCorrectBool(q.answerKey?.correctBoolean ?? true);
    setFExpected(q.answerKey?.expectedShortAnswer || '');
    setFRubric(q.answerKey?.rubric || '');
    setFExplanation(q.answerKey?.explanation || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        subjectId: Number(fSubjectId),
        topicId: fTopicId ? Number(fTopicId) : null,
        type: fType,
        prompt: fPrompt,
        codeSnippet: fCode.trim() || null,
        difficulty: fDifficulty,
        marks: Number(fMarks) || 1,
        negativeMarks: Number(fNegMarks) || 0,
        status: fStatus,
        options:
          fType === 'single_mcq' || fType === 'multi_mcq'
            ? fOptions.filter((o) => o.content.trim().length > 0)
            : undefined,
        correctBoolean: fType === 'true_false' ? fCorrectBool : null,
        expectedShortAnswer: fType === 'short_answer' ? fExpected : null,
        rubric: fType === 'short_answer' ? fRubric : null,
        explanation: fExplanation,
      };

      if (editingQuestion) {
        await apiRequest(`/api/questions/${editingQuestion.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/questions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadQuestions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save question.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/questions/${id}`, { method: 'DELETE' });
      await loadQuestions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete question.');
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({ name: newSubjName, code: newSubjCode }),
      });
      setNewSubjName('');
      setNewSubjCode('');
      setNewSubjOpen(false);
      await onRefreshSubjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create subject.');
    }
  };

  const filteredTopics = topics.filter((t) => t.subjectId === Number(fSubjectId));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">Question Bank</h1>
          <p className="text-sm text-[#556C86] mt-1">
            Private answer keys remain server-side only and are never returned to candidate sessions.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setNewSubjOpen(true)}
            className="px-3.5 py-2 text-sm font-medium text-[#213B58] bg-white border border-[#D9E4F0] hover:bg-[#F5F8FC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Add Subject
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={subjects.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            New Question
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
          {error}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="p-4 rounded-xl bg-white border border-[#D9E4F0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-[#768BA3] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search question text or topic..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-[#F5F8FC] focus:bg-white transition-colors"
          />
        </div>
        <select
          value={subjectId}
          onChange={(e) => setSubjectId(e.target.value)}
          aria-label="Filter by subject"
          className="px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white text-[#213B58]"
        >
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by question type"
          className="px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white text-[#213B58]"
        >
          <option value="">All types</option>
          <option value="single_mcq">Single MCQ</option>
          <option value="multi_mcq">Multiple MCQ</option>
          <option value="true_false">True / False</option>
          <option value="short_answer">Short Answer</option>
        </select>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value)}
            aria-label="Filter by difficulty"
            className="px-2.5 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white text-[#213B58]"
          >
            <option value="">Level</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="px-2.5 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white text-[#213B58]"
          >
            <option value="">Status</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white border border-[#D9E4F0] overflow-hidden">
        <div className="px-5 py-3 border-b border-[#D9E4F0] flex items-center justify-between text-xs text-[#556C86]">
          <span className="tabular-nums">{questions.length} question{questions.length === 1 ? '' : 's'} shown</span>
          <span>Answer keys protected server-side</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F5F8FC] border-b border-[#D9E4F0] text-xs font-medium text-[#556C86]">
                <th className="py-3 px-4">Question Prompt</th>
                <th className="py-3 px-4 whitespace-nowrap">Subject / Topic</th>
                <th className="py-3 px-4 whitespace-nowrap">Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Difficulty</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Marks</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBF1F7] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#556C86]">Loading questions...</td>
                </tr>
              ) : questions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#556C86]">
                    No questions match your current filters. Add a subject or create your first question.
                  </td>
                </tr>
              ) : (
                questions.map((q) => (
                  <tr key={q.id} className="hover:bg-[#F5F8FC]/60 transition-colors">
                    <td className="py-3.5 px-4 max-w-md">
                      <p className="text-[#213B58] font-medium line-clamp-2 leading-snug">{q.prompt}</p>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <p className="text-[#213B58]">{q.subjectName}</p>
                      <p className="text-xs text-[#556C86]">{q.topicName || 'General'}</p>
                    </td>
                    <td className="py-3.5 px-4 text-[#556C86] whitespace-nowrap">{TYPE_LABELS[q.type]}</td>
                    <td className="py-3.5 px-4 capitalize text-[#556C86] whitespace-nowrap">{q.difficulty}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#213B58] whitespace-nowrap">
                      {q.marks}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={q.status === 'published' ? 'text-[#2B6E44] font-medium text-xs' : 'text-[#8C6213] font-medium text-xs'}>
                        {q.status === 'published' ? 'Published' : 'Draft'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(q)}
                          className="p-1.5 rounded-md text-[#556C86] hover:bg-[#DCEBFA] hover:text-[#213B58] cursor-pointer"
                          aria-label={`Edit question ${q.id}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(q.id)}
                          className="p-1.5 rounded-md text-[#556C86] hover:bg-[#FEF3F2] hover:text-[#B42318] cursor-pointer"
                          aria-label={`Delete question ${q.id}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Subject Modal */}
      {newSubjOpen && (
        <div className="fixed inset-0 z-50 bg-[#213B58]/35 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSubject} className="w-full max-w-md bg-white rounded-xl border border-[#D9E4F0] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[#213B58]">Add Subject</h2>
              <button type="button" onClick={() => setNewSubjOpen(false)} className="text-[#556C86] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#556C86] mb-1">Subject Name</label>
              <input
                required
                value={newSubjName}
                onChange={(e) => setNewSubjName(e.target.value)}
                placeholder="e.g. Data Structures"
                className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#556C86] mb-1">Short Code</label>
              <input
                required
                value={newSubjCode}
                onChange={(e) => setNewSubjCode(e.target.value)}
                placeholder="e.g. DSA"
                className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg uppercase"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNewSubjOpen(false)} className="px-4 py-2 text-sm text-[#556C86] border border-[#D9E4F0] rounded-lg cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] rounded-lg cursor-pointer">
                Save Subject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Question Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#213B58]/35 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-white rounded-xl border border-[#D9E4F0] p-6 my-8 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D9E4F0]">
              <h2 className="text-lg font-semibold text-[#213B58]">
                {editingQuestion ? 'Edit Question' : 'Create Question'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[#556C86] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Subject</label>
                <select
                  value={fSubjectId}
                  onChange={(e) => {
                    setFSubjectId(Number(e.target.value));
                    setFTopicId('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Topic</label>
                <select
                  value={fTopicId}
                  onChange={(e) => setFTopicId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                >
                  <option value="">General</option>
                  {filteredTopics.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Question Type</label>
                <select
                  value={fType}
                  onChange={(e) => setFType(e.target.value as BankQuestion['type'])}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                >
                  <option value="single_mcq">Single-answer MCQ</option>
                  <option value="multi_mcq">Multiple-answer MCQ</option>
                  <option value="true_false">True / False</option>
                  <option value="short_answer">Short Answer (Manual)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#556C86] mb-1">Question Prompt</label>
              <textarea
                required
                rows={3}
                value={fPrompt}
                onChange={(e) => setFPrompt(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                placeholder="Write a clear, unambiguous assessment question..."
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#556C86] mb-1">Optional Code Snippet</label>
              <textarea
                rows={2}
                value={fCode}
                onChange={(e) => setFCode(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#D9E4F0] rounded-lg bg-[#F5F8FC]"
                placeholder="Optional code block displayed neatly to candidates..."
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Difficulty</label>
                <select
                  value={fDifficulty}
                  onChange={(e) => setFDifficulty(e.target.value as BankQuestion['difficulty'])}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Marks</label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={fMarks}
                  onChange={(e) => setFMarks(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Negative Penalty</label>
                <input
                  type="number"
                  min="0"
                  step="0.25"
                  value={fNegMarks}
                  onChange={(e) => setFNegMarks(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Status</label>
                <select
                  value={fStatus}
                  onChange={(e) => setFStatus(e.target.value as 'draft' | 'published')}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
            </div>

            {/* Answer Key Section (Server-Protected) */}
            <div className="p-4 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0] space-y-3">
              <p className="text-xs font-semibold text-[#213B58]">
                Private Answer Key (stored strictly on server)
              </p>

              {(fType === 'single_mcq' || fType === 'multi_mcq') && (
                <div className="space-y-2">
                  {fOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type={fType === 'single_mcq' ? 'radio' : 'checkbox'}
                        name="correct-option"
                        checked={opt.isCorrect}
                        onChange={() => {
                          if (fType === 'single_mcq') {
                            setFOptions((prev) => prev.map((o, i) => ({ ...o, isCorrect: i === idx })));
                          } else {
                            setFOptions((prev) =>
                              prev.map((o, i) => (i === idx ? { ...o, isCorrect: !o.isCorrect } : o)),
                            );
                          }
                        }}
                        aria-label={`Mark option ${idx + 1} as correct`}
                      />
                      <input
                        value={opt.content}
                        onChange={(e) =>
                          setFOptions((prev) =>
                            prev.map((o, i) => (i === idx ? { ...o, content: e.target.value } : o)),
                          )
                        }
                        placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                        className="flex-1 px-3 py-1.5 text-sm border border-[#D9E4F0] rounded-lg bg-white"
                      />
                    </div>
                  ))}
                  {fOptions.length < 6 && (
                    <button
                      type="button"
                      onClick={() => setFOptions((prev) => [...prev, { content: '', isCorrect: false }])}
                      className="text-xs font-medium text-[#3776B5] hover:underline cursor-pointer"
                    >
                      + Add option
                    </button>
                  )}
                </div>
              )}

              {fType === 'true_false' && (
                <div className="flex items-center gap-4 text-sm">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={fCorrectBool === true}
                      onChange={() => setFCorrectBool(true)}
                    />
                    True
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={fCorrectBool === false}
                      onChange={() => setFCorrectBool(false)}
                    />
                    False
                  </label>
                </div>
              )}

              {fType === 'short_answer' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-[#556C86] mb-1">Expected Answer</label>
                    <textarea
                      rows={2}
                      value={fExpected}
                      onChange={(e) => setFExpected(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#556C86] mb-1">Grading Rubric</label>
                    <input
                      value={fRubric}
                      onChange={(e) => setFRubric(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-[#556C86] mb-1">Explanation (shown only when policy permits)</label>
                <textarea
                  rows={2}
                  value={fExplanation}
                  onChange={(e) => setFExplanation(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9E4F0]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm text-[#556C86] border border-[#D9E4F0] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingQuestion ? 'Update Question' : 'Create Question'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
