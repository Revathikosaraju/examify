export type UserRole = 'admin' | 'examiner' | 'candidate';

export interface SessionProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  institutionId: number | null;
  institutionName: string | null;
  role: UserRole;
  department: string;
  studentCode: string;
  isDemo: boolean;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string;
}

export interface PublicOverview {
  institutionName?: string;
  questionCount: number;
  examCount: number;
  subjects: { id: number; name: string; code: string; description: string; questionCount: number }[];
  sampleExams: {
    id: number;
    title: string;
    description: string;
    durationMinutes: number;
    totalMarks: string;
    negativeMarkingEnabled: boolean;
  }[];
}

export interface Subject {
  id: number;
  name: string;
  code: string;
  description: string;
}

export interface Topic {
  id: number;
  subjectId: number;
  name: string;
  description: string;
}

export interface QuestionOption {
  id: number;
  label: string;
  content: string;
  sortOrder?: number;
}

export interface QuestionAnswerKey {
  correctOptionIds: number[];
  correctBoolean: boolean | null;
  expectedShortAnswer: string | null;
  rubric: string | null;
  explanation: string;
}

export interface BankQuestion {
  id: number;
  subjectId: number;
  subjectName: string;
  topicId: number | null;
  topicName: string | null;
  type: 'single_mcq' | 'multi_mcq' | 'true_false' | 'short_answer';
  prompt: string;
  codeSnippet: string | null;
  imageUrl: string | null;
  difficulty: 'easy' | 'medium' | 'hard';
  marks: number;
  negativeMarks: number;
  status: 'draft' | 'published';
  options: QuestionOption[];
  answerKey: QuestionAnswerKey | null;
}

export interface ExamSummary {
  id: number;
  title: string;
  description: string;
  instructions: string;
  subjectId: number | null;
  subjectName: string;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  totalMarks: number;
  passingMarks: number;
  negativeMarkingEnabled: boolean;
  negativeMarkingPerWrong: number;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  maxAttempts: number;
  visibility: 'assigned' | 'public';
  resultPolicy: 'immediate' | 'scheduled' | 'manual';
  revealAnswers: boolean;
  revealExplanations: boolean;
  status: 'draft' | 'published' | 'closed';
  currentVersionNumber: number;
  questionCount: number;
  attemptCount: number;
  isLockedByAttempts: boolean;
  myAttemptsUsed: number;
  activeAttemptId: number | null;
  latestCompletedAttemptId: number | null;
  latestResultPublished: boolean;
  latestPercentage: number | null;
}

export interface AttemptQuestion {
  id: number;
  subjectName: string;
  topicName: string | null;
  type: 'single_mcq' | 'multi_mcq' | 'true_false' | 'short_answer';
  prompt: string;
  codeSnippet: string | null;
  imageUrl: string | null;
  difficulty: 'easy' | 'medium' | 'hard';
  marks: number;
  negativeMarks: number;
  options: QuestionOption[];
}

export interface SavedAnswerRecord {
  questionId: number;
  selectedOptionIds: number[];
  booleanAnswer: boolean | null;
  textAnswer: string | null;
  markedForReview: boolean;
  updatedAt?: string;
}

export interface AttemptSessionPayload {
  attempt: {
    id: number;
    examId: number;
    attemptNumber: number;
    status: 'in_progress' | 'submitted' | 'expired' | 'evaluated';
    startedAt: string;
    deadlineAt: string;
    submittedAt: string | null;
    serverNow: string;
  };
  exam: {
    title: string;
    description: string;
    instructions: string;
    durationMinutes: number;
    totalMarks: number;
    passingMarks: number;
    negativeMarkingEnabled: boolean;
    negativeMarkingPerWrong: number;
  };
  questions: AttemptQuestion[];
  answers: SavedAnswerRecord[];
}

export interface CandidateResultPayload {
  published: boolean;
  examTitle: string;
  submittedAt: string | null;
  evaluationStatus?: string;
  message?: string;
  passingMarks?: number;
  negativeMarkingEnabled?: boolean;
  result?: {
    id: number;
    totalMarks: number;
    obtainedMarks: number;
    objectiveMarks: number;
    manualMarks: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    pendingReviewCount: number;
    percentage: number;
    passed: boolean;
    evaluationStatus: string;
    isPublished: boolean;
    publishedAt: string | null;
  };
  breakdown?: {
    questionId: number;
    subjectName: string;
    topicName: string | null;
    type: 'single_mcq' | 'multi_mcq' | 'true_false' | 'short_answer';
    difficulty: 'easy' | 'medium' | 'hard';
    prompt: string;
    codeSnippet: string | null;
    options: QuestionOption[];
    selectedOptionIds: number[];
    booleanAnswer: boolean | null;
    textAnswer: string | null;
    outcome: 'correct' | 'incorrect' | 'unanswered' | 'pending_review' | 'manually_graded';
    marksAwarded: number;
    maxMarks: number;
    manualFeedback: string | null;
    correctOptionIds?: number[];
    correctBoolean?: boolean | null;
    expectedShortAnswer?: string | null;
    explanation?: string;
  }[];
}

export interface PendingReviewItem {
  resultId: number;
  attemptId: number;
  examId: number;
  examTitle: string;
  candidateName: string;
  candidateEmail: string;
  submittedAt: string | null;
  questions: {
    questionId: number;
    prompt: string;
    maxMarks: number;
    candidateAnswer: string;
    expectedShortAnswer: string;
    rubric: string;
  }[];
}

export interface ResultRow {
  resultId: number;
  attemptId: number;
  examId: number;
  examTitle: string;
  candidateName: string;
  candidateEmail: string;
  studentCode: string;
  totalMarks: number;
  obtainedMarks: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  pendingReviewCount: number;
  percentage: number;
  passed: boolean;
  evaluationStatus: string;
  isPublished: boolean;
  publishedAt: string | null;
  submittedAt: string | null;
  attemptStatus: string;
}

export interface AnalyticsPayload {
  kpis: {
    totalQuestions: number;
    publishedExams: number;
    totalAttempts: number;
    avgScore: number;
    passRate: number;
    pendingReviews: number;
    completionRate: number;
  };
  topicStats: { name: string; subject: string; correct: number; total: number; accuracy: number }[];
  difficultyStats: { difficulty: string; accuracy: number; responses: number; questionCount: number }[];
  subjectInventory: { name: string; count: number; topics: number }[];
  examSummary: {
    id: number;
    title: string;
    status: string;
    subjectName: string;
    attempts: number;
    avgPercentage: number;
    passRate: number;
    pendingReviews: number;
    unpublishedCount: number;
  }[];
}
