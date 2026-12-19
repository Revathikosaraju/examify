import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const institutions = pgTable('institutions', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  code: text('code').notNull().unique(),
  description: text('description').default('').notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID or isolated demo key
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url'),
  institutionId: integer('institution_id').references(() => institutions.id, { onDelete: 'set null' }),
  role: text('role').$type<'admin' | 'examiner' | 'candidate'>().default('candidate').notNull(),
  department: text('department').default('').notNull(),
  studentCode: text('student_code').default('').notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    institutionId: integer('institution_id')
      .references(() => institutions.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').$type<'admin' | 'examiner' | 'candidate'>().notNull(),
    status: text('status').$type<'active' | 'invited' | 'pending' | 'revoked'>().default('active').notNull(),
    invitedBy: integer('invited_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('memberships_profile_institution_idx').on(table.profileId, table.institutionId)],
);

export const invitations = pgTable('invitations', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id, { onDelete: 'cascade' })
    .notNull(),
  email: text('email').notNull(),
  role: text('role').$type<'admin' | 'examiner'>().notNull(),
  token: text('token').notNull().unique(),
  status: text('status').$type<'pending' | 'accepted' | 'revoked'>().default('pending').notNull(),
  createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  description: text('description').default('').notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const topics = pgTable('topics', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  topicId: integer('topic_id')
    .references(() => topics.id, { onDelete: 'set null' }),
  createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
  type: text('type').$type<'single_mcq' | 'multi_mcq' | 'true_false' | 'short_answer'>().notNull(),
  prompt: text('prompt').notNull(),
  codeSnippet: text('code_snippet'),
  imageUrl: text('image_url'),
  difficulty: text('difficulty').$type<'easy' | 'medium' | 'hard'>().default('medium').notNull(),
  marks: numeric('marks', { precision: 6, scale: 2 }).default('1.00').notNull(),
  negativeMarks: numeric('negative_marks', { precision: 6, scale: 2 }).default('0.00').notNull(),
  status: text('status').$type<'draft' | 'published'>().default('draft').notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const questionOptions = pgTable('question_options', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull(), // A, B, C, D...
  content: text('content').notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
});

// Strictly server-side only! Never return this table in candidate queries.
export const privateAnswerKeys = pgTable('private_answer_keys', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  correctOptionIds: jsonb('correct_option_ids').$type<number[]>().default([]).notNull(),
  correctBoolean: boolean('correct_boolean'),
  expectedShortAnswer: text('expected_short_answer'),
  rubric: text('rubric'),
  explanation: text('explanation').default('').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const exams = pgTable('exams', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
  createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').default('').notNull(),
  instructions: text('instructions').default('').notNull(),
  durationMinutes: integer('duration_minutes').default(30).notNull(),
  startsAt: timestamp('starts_at').notNull(),
  endsAt: timestamp('ends_at').notNull(),
  totalMarks: numeric('total_marks', { precision: 8, scale: 2 }).default('0.00').notNull(),
  passingMarks: numeric('passing_marks', { precision: 8, scale: 2 }).default('0.00').notNull(),
  negativeMarkingEnabled: boolean('negative_marking_enabled').default(false).notNull(),
  negativeMarkingPerWrong: numeric('negative_marking_per_wrong', { precision: 6, scale: 2 }).default('0.25').notNull(),
  randomizeQuestions: boolean('randomize_questions').default(false).notNull(),
  randomizeOptions: boolean('randomize_options').default(false).notNull(),
  maxAttempts: integer('max_attempts').default(1).notNull(),
  visibility: text('visibility').$type<'assigned' | 'public'>().default('assigned').notNull(),
  resultPolicy: text('result_policy').$type<'immediate' | 'scheduled' | 'manual'>().default('manual').notNull(),
  resultPublishAt: timestamp('result_publish_at'),
  revealAnswers: boolean('reveal_answers').default(true).notNull(),
  revealExplanations: boolean('reveal_explanations').default(true).notNull(),
  status: text('status').$type<'draft' | 'published' | 'closed'>().default('draft').notNull(),
  currentVersionNumber: integer('current_version_number').default(1).notNull(),
  publishedAt: timestamp('published_at'),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export interface SnapshotQuestionOption {
  id: number;
  label: string;
  content: string;
  sortOrder: number;
}

export interface SnapshotQuestionItem {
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
  options: SnapshotQuestionOption[];
}

export interface SnapshotPrivateKeyItem {
  questionId: number;
  correctOptionIds: number[];
  correctBoolean: boolean | null;
  expectedShortAnswer: string | null;
  rubric: string | null;
  explanation: string;
}

export interface ExamSnapshotPayload {
  title: string;
  description: string;
  instructions: string;
  durationMinutes: number;
  totalMarks: number;
  passingMarks: number;
  negativeMarkingEnabled: boolean;
  negativeMarkingPerWrong: number;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  revealAnswers: boolean;
  revealExplanations: boolean;
  resultPolicy: 'immediate' | 'scheduled' | 'manual';
  questions: SnapshotQuestionItem[];
}

export const examVersions = pgTable(
  'exam_versions',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .references(() => exams.id, { onDelete: 'cascade' })
      .notNull(),
    versionNumber: integer('version_number').notNull(),
    snapshotJson: jsonb('snapshot_json').$type<ExamSnapshotPayload>().notNull(),
    // Strictly server-side snapshot of answer keys at the time this exam version was published
    privateKeysJson: jsonb('private_keys_json').$type<SnapshotPrivateKeyItem[]>().notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('exam_versions_exam_version_idx').on(table.examId, table.versionNumber)],
);

export const examQuestions = pgTable(
  'exam_questions',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .references(() => exams.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    marksOverride: numeric('marks_override', { precision: 6, scale: 2 }),
  },
  (table) => [uniqueIndex('exam_questions_exam_question_idx').on(table.examId, table.questionId)],
);

export const candidateAssignments = pgTable(
  'candidate_assignments',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .references(() => exams.id, { onDelete: 'cascade' })
      .notNull(),
    candidateProfileId: integer('candidate_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    assignedBy: integer('assigned_by').references(() => profiles.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('candidate_assignments_exam_candidate_idx').on(table.examId, table.candidateProfileId)],
);

export const attempts = pgTable(
  'attempts',
  {
    id: serial('id').primaryKey(),
    examId: integer('exam_id')
      .references(() => exams.id, { onDelete: 'cascade' })
      .notNull(),
    examVersionId: integer('exam_version_id')
      .references(() => examVersions.id, { onDelete: 'restrict' })
      .notNull(),
    candidateProfileId: integer('candidate_profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    attemptNumber: integer('attempt_number').default(1).notNull(),
    status: text('status').$type<'in_progress' | 'submitted' | 'expired' | 'evaluated'>().default('in_progress').notNull(),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    deadlineAt: timestamp('deadline_at').notNull(),
    submittedAt: timestamp('submitted_at'),
    questionOrderJson: jsonb('question_order_json').$type<number[]>().default([]).notNull(),
    optionOrderJson: jsonb('option_order_json').$type<Record<string, number[]>>().default({}).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('attempts_exam_candidate_number_idx').on(table.examId, table.candidateProfileId, table.attemptNumber)],
);

export const attemptAnswers = pgTable(
  'attempt_answers',
  {
    id: serial('id').primaryKey(),
    attemptId: integer('attempt_id')
      .references(() => attempts.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id').notNull(),
    selectedOptionIds: jsonb('selected_option_ids').$type<number[]>().default([]).notNull(),
    booleanAnswer: boolean('boolean_answer'),
    textAnswer: text('text_answer'),
    markedForReview: boolean('marked_for_review').default(false).notNull(),
    answeredAt: timestamp('answered_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('attempt_answers_attempt_question_idx').on(table.attemptId, table.questionId)],
);

export const results = pgTable('results', {
  id: serial('id').primaryKey(),
  attemptId: integer('attempt_id')
    .references(() => attempts.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  candidateProfileId: integer('candidate_profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  totalMarks: numeric('total_marks', { precision: 8, scale: 2 }).default('0.00').notNull(),
  obtainedMarks: numeric('obtained_marks', { precision: 8, scale: 2 }).default('0.00').notNull(),
  objectiveMarks: numeric('objective_marks', { precision: 8, scale: 2 }).default('0.00').notNull(),
  manualMarks: numeric('manual_marks', { precision: 8, scale: 2 }).default('0.00').notNull(),
  correctCount: integer('correct_count').default(0).notNull(),
  incorrectCount: integer('incorrect_count').default(0).notNull(),
  unansweredCount: integer('unanswered_count').default(0).notNull(),
  pendingReviewCount: integer('pending_review_count').default(0).notNull(),
  percentage: numeric('percentage', { precision: 5, scale: 2 }).default('0.00').notNull(),
  passed: boolean('passed').default(false).notNull(),
  evaluationStatus: text('evaluation_status').$type<'auto_graded' | 'needs_review' | 'completed'>().default('auto_graded').notNull(),
  isPublished: boolean('is_published').default(false).notNull(),
  publishedAt: timestamp('published_at'),
  publishedBy: integer('published_by').references(() => profiles.id, { onDelete: 'set null' }),
  evaluatedAt: timestamp('evaluated_at').defaultNow().notNull(),
});

export const manualReviews = pgTable(
  'manual_reviews',
  {
    id: serial('id').primaryKey(),
    attemptId: integer('attempt_id')
      .references(() => attempts.id, { onDelete: 'cascade' })
      .notNull(),
    resultId: integer('result_id')
      .references(() => results.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id').notNull(),
    reviewerProfileId: integer('reviewer_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    awardedMarks: numeric('awarded_marks', { precision: 6, scale: 2 }).default('0.00').notNull(),
    maxMarks: numeric('max_marks', { precision: 6, scale: 2 }).default('0.00').notNull(),
    feedback: text('feedback').default('').notNull(),
    reviewedAt: timestamp('reviewed_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('manual_reviews_attempt_question_idx').on(table.attemptId, table.questionId)],
);

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  institutionId: integer('institution_id').references(() => institutions.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  message: text('message').notNull(),
  type: text('type').$type<'exam_assigned' | 'results_published' | 'invitation' | 'review_completed'>().default('exam_assigned').notNull(),
  read: boolean('read').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id').references(() => institutions.id, { onDelete: 'cascade' }),
  actorProfileId: integer('actor_profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').default('').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
