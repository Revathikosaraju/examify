import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { BankQuestion, Subject } from '../types.ts';

interface ExamWizardModalProps {
  subjects: Subject[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}

interface MemberItem {
  id: number;
  fullName: string;
  email: string;
  role: string;
}

const STEPS = ['Details & Schedule', 'Scoring & Rules', 'Select Questions', 'Assign & Publish'];

export function ExamWizardModal({ subjects, onClose, onCreated }: ExamWizardModalProps) {
  const [step, setStep] = useState(0);
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [candidates, setCandidates] = useState<MemberItem[]>([]);
  const [qSearch, setQSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const nextMonth = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30);
  const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState(
    'Read each question carefully. Your responses autosave continuously, and the server enforces the exam deadline.',
  );
  const [subjectId, setSubjectId] = useState<string>(subjects[0] ? String(subjects[0].id) : '');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [startsAt, setStartsAt] = useState(toLocalInput(now));
  const [endsAt, setEndsAt] = useState(toLocalInput(nextMonth));

  const [passingMarks, setPassingMarks] = useState('5');
  const [negativeMarkingEnabled, setNegativeMarkingEnabled] = useState(true);
  const [negativeMarkingPerWrong, setNegativeMarkingPerWrong] = useState('0.25');
  const [randomizeQuestions, setRandomizeQuestions] = useState(false);
  const [randomizeOptions, setRandomizeOptions] = useState(false);
  const [maxAttempts, setMaxAttempts] = useState('1');
  const [visibility, setVisibility] = useState<'assigned' | 'public'>('public');
  const [resultPolicy, setResultPolicy] = useState<'immediate' | 'manual' | 'scheduled'>('immediate');
  const [revealAnswers, setRevealAnswers] = useState(true);
  const [revealExplanations, setRevealExplanations] = useState(true);

  const [selectedQIds, setSelectedQIds] = useState<number[]>([]);
  const [selectedCandIds, setSelectedCandIds] = useState<number[]>([]);

  useEffect(() => {
    Promise.all([
      apiRequest<{ questions: BankQuestion[] }>('/api/questions?status=published'),
      apiRequest<{ members: MemberItem[] }>('/api/institution/members'),
    ])
      .then(([qRes, mRes]) => {
        setQuestions(qRes.questions);
        setCandidates(mRes.members.filter((m) => m.role === 'candidate'));
      })
      .catch(() => setError('Unable to load question bank or candidates.'));
  }, []);

  const totalMarks = questions
    .filter((q) => selectedQIds.includes(q.id))
    .reduce((sum, q) => sum + Number(q.marks), 0);

  const filteredQuestions = questions.filter((q) => {
    if (!qSearch.trim()) return true;
    return `${q.prompt} ${q.subjectName} ${q.topicName || ''}`.toLowerCase().includes(qSearch.toLowerCase());
  });

  const toggleQ = (id: number) => {
    setSelectedQIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleCand = (id: number) => {
    setSelectedCandIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submitExam = async (publish: boolean) => {
    if (!title.trim() || selectedQIds.length === 0) {
      setError('Provide an exam title and select at least one question.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/api/exams', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
          subjectId: subjectId ? Number(subjectId) : null,
          durationMinutes: Number(durationMinutes) || 30,
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
          passingMarks: Math.min(Number(passingMarks) || 0, totalMarks),
          negativeMarkingEnabled,
          negativeMarkingPerWrong: Number(negativeMarkingPerWrong) || 0.25,
          randomizeQuestions,
          randomizeOptions,
          maxAttempts: Number(maxAttempts) || 1,
          visibility,
          resultPolicy,
          revealAnswers,
          revealExplanations,
          questionIds: selectedQIds,
          assignedCandidateIds: selectedCandIds,
          publish,
        }),
      });
      await onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save exam.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#213B58]/40 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white rounded-xl border border-[#D9E4F0] flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-[#D9E4F0] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#213B58]">Create Examination</h2>
            <p className="text-xs text-[#556C86] mt-0.5">
              Step {step + 1} of {STEPS.length} · {STEPS[step]}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-[#556C86] hover:text-[#213B58] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 py-3 bg-[#F5F8FC] border-b border-[#D9E4F0] grid grid-cols-4 gap-2">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              className={`flex items-center gap-2 text-xs font-medium py-1.5 px-2 rounded-md transition-colors cursor-pointer ${
                idx === step
                  ? 'bg-[#DCEBFA] text-[#213B58]'
                  : idx < step
                    ? 'text-[#3776B5]'
                    : 'text-[#768BA3]'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white border border-[#D9E4F0] flex items-center justify-center shrink-0 tabular-nums">
                {idx < step ? <Check className="w-3 h-3 text-[#3776B5]" /> : idx + 1}
              </span>
              <span className="truncate hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="px-4 py-2.5 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
              {error}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Exam Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Midterm Web Engineering Assessment"
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Primary Subject</label>
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                  >
                    <option value="">Multi-subject</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Duration (minutes)</label>
                  <input
                    type="number"
                    min="5"
                    max="300"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Window Opens</label>
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Window Closes</label>
                  <input
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Candidate Instructions</label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Passing Marks</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={passingMarks}
                    onChange={(e) => setPassingMarks(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Max Attempts</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C86] mb-1">Result Publication</label>
                  <select
                    value={resultPolicy}
                    onChange={(e) => setResultPolicy(e.target.value as 'immediate' | 'manual' | 'scheduled')}
                    className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                  >
                    <option value="immediate">Immediate (objective only)</option>
                    <option value="manual">Manual examiner release</option>
                    <option value="scheduled">Scheduled release</option>
                  </select>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0] space-y-3">
                <label className="flex items-center justify-between cursor-pointer text-sm">
                  <span className="font-medium text-[#213B58]">Enable negative marking</span>
                  <input
                    type="checkbox"
                    checked={negativeMarkingEnabled}
                    onChange={(e) => setNegativeMarkingEnabled(e.target.checked)}
                  />
                </label>
                {negativeMarkingEnabled && (
                  <div className="max-w-xs">
                    <label className="block text-xs text-[#556C86] mb-1">Default penalty per incorrect objective answer</label>
                    <input
                      type="number"
                      min="0"
                      step="0.25"
                      value={negativeMarkingPerWrong}
                      onChange={(e) => setNegativeMarkingPerWrong(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm border border-[#D9E4F0] rounded-lg bg-white tabular-nums"
                    />
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[#D9E4F0] cursor-pointer">
                  <input type="checkbox" checked={randomizeQuestions} onChange={(e) => setRandomizeQuestions(e.target.checked)} />
                  Randomize question order per candidate
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[#D9E4F0] cursor-pointer">
                  <input type="checkbox" checked={randomizeOptions} onChange={(e) => setRandomizeOptions(e.target.checked)} />
                  Randomize answer option order
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[#D9E4F0] cursor-pointer">
                  <input type="checkbox" checked={revealAnswers} onChange={(e) => setRevealAnswers(e.target.checked)} />
                  Reveal correct answers after publication
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg border border-[#D9E4F0] cursor-pointer">
                  <input type="checkbox" checked={revealExplanations} onChange={(e) => setRevealExplanations(e.target.checked)} />
                  Reveal explanations after publication
                </label>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <input
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                  placeholder="Filter published questions..."
                  className="px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg sm:w-80"
                />
                <span className="text-xs font-medium text-[#3776B5] tabular-nums">
                  {selectedQIds.length} selected · {totalMarks} total marks
                </span>
              </div>
              <div className="border border-[#D9E4F0] rounded-lg divide-y divide-[#EBF1F7] max-h-72 overflow-y-auto">
                {filteredQuestions.map((q) => {
                  const checked = selectedQIds.includes(q.id);
                  return (
                    <label
                      key={q.id}
                      className={`flex items-start gap-3 p-3 cursor-pointer hover:bg-[#F5F8FC] ${
                        checked ? 'bg-[#DCEBFA]/35' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleQ(q.id)}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-[#213B58] font-medium line-clamp-2">{q.prompt}</p>
                        <p className="text-xs text-[#556C86] mt-0.5">
                          {q.subjectName} · {q.difficulty} · {q.marks} mark{q.marks === 1 ? '' : 's'}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#556C86] mb-1">Visibility</label>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as 'assigned' | 'public')}
                  className="w-full max-w-sm px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
                >
                  <option value="public">Public within institution / open registration</option>
                  <option value="assigned">Assigned candidates only</option>
                </select>
              </div>

              {candidates.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-[#556C86] mb-2">
                    Assign specific candidates ({selectedCandIds.length} selected)
                  </p>
                  <div className="border border-[#D9E4F0] rounded-lg divide-y divide-[#EBF1F7] max-h-40 overflow-y-auto">
                    {candidates.map((c) => (
                      <label key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-[#F5F8FC]">
                        <input
                          type="checkbox"
                          checked={selectedCandIds.includes(c.id)}
                          onChange={() => toggleCand(c.id)}
                        />
                        <span className="font-medium text-[#213B58]">{c.fullName}</span>
                        <span className="text-xs text-[#556C86] ml-auto">{c.email}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-lg bg-[#F5F8FC] border border-[#D9E4F0] text-sm space-y-1.5">
                <p className="font-semibold text-[#213B58]">Summary before publishing snapshot</p>
                <p className="text-[#556C86]">
                  Title: <span className="text-[#213B58] font-medium">{title || 'Untitled Exam'}</span>
                </p>
                <p className="text-[#556C86] tabular-nums">
                  {selectedQIds.length} questions · {totalMarks} total marks · Pass mark: {Math.min(Number(passingMarks) || 0, totalMarks)} · {durationMinutes} minutes
                </p>
                <p className="text-xs text-[#556C86]">
                  Once published, a versioned snapshot preserves question content and answer keys separately on the server.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#D9E4F0] flex items-center justify-between">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#556C86] border border-[#D9E4F0] rounded-lg disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>

          <div className="flex items-center gap-2">
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitExam(false)}
                  className="px-4 py-2 text-sm font-medium text-[#213B58] bg-white border border-[#D9E4F0] hover:bg-[#F5F8FC] rounded-lg cursor-pointer"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitExam(true)}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Publishing...' : 'Publish Exam'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
