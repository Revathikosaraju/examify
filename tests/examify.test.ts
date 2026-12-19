import assert from 'node:assert/strict';
import {
  evaluateAttemptSnapshot,
  isAttemptExpired,
} from '../src/server/scoring.ts';
import { createDemoToken, verifyDemoToken } from '../src/server/auth.ts';
import { DEMO_WEB_QUESTIONS } from '../src/db/demo-questions-web.ts';
import { DEMO_FRAMEWORK_QUESTIONS } from '../src/db/demo-questions-frameworks.ts';
import type { ExamSnapshotPayload, SnapshotPrivateKeyItem } from '../src/db/schema.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const sampleSnapshot: ExamSnapshotPayload = {
  title: 'Test Assessment',
  description: '',
  instructions: '',
  durationMinutes: 20,
  totalMarks: 9,
  passingMarks: 5,
  negativeMarkingEnabled: true,
  negativeMarkingPerWrong: 0.25,
  randomizeQuestions: false,
  randomizeOptions: false,
  revealAnswers: true,
  revealExplanations: true,
  resultPolicy: 'manual',
  questions: [
    {
      id: 1,
      subjectId: 1,
      subjectName: 'JS',
      topicId: null,
      topicName: 'Scope',
      type: 'single_mcq',
      prompt: 'Q1',
      codeSnippet: null,
      imageUrl: null,
      difficulty: 'easy',
      marks: 2,
      negativeMarks: 0.5,
      options: [
        { id: 10, label: 'A', content: 'A', sortOrder: 0 },
        { id: 11, label: 'B', content: 'B', sortOrder: 1 },
      ],
    },
    {
      id: 2,
      subjectId: 1,
      subjectName: 'JS',
      topicId: null,
      topicName: 'Types',
      type: 'multi_mcq',
      prompt: 'Q2',
      codeSnippet: null,
      imageUrl: null,
      difficulty: 'medium',
      marks: 2,
      negativeMarks: 0,
      options: [
        { id: 20, label: 'A', content: 'A', sortOrder: 0 },
        { id: 21, label: 'B', content: 'B', sortOrder: 1 },
        { id: 22, label: 'C', content: 'C', sortOrder: 2 },
      ],
    },
    {
      id: 3,
      subjectId: 1,
      subjectName: 'JS',
      topicId: null,
      topicName: 'Async',
      type: 'true_false',
      prompt: 'Q3',
      codeSnippet: null,
      imageUrl: null,
      difficulty: 'easy',
      marks: 1,
      negativeMarks: 0.25,
      options: [],
    },
    {
      id: 4,
      subjectId: 1,
      subjectName: 'JS',
      topicId: null,
      topicName: 'Closures',
      type: 'short_answer',
      prompt: 'Q4',
      codeSnippet: null,
      imageUrl: null,
      difficulty: 'medium',
      marks: 4,
      negativeMarks: 0,
      options: [],
    },
  ],
};

const sampleKeys: SnapshotPrivateKeyItem[] = [
  { questionId: 1, correctOptionIds: [11], correctBoolean: null, expectedShortAnswer: null, rubric: null, explanation: 'B' },
  { questionId: 2, correctOptionIds: [20, 22], correctBoolean: null, expectedShortAnswer: null, rubric: null, explanation: 'A,C' },
  { questionId: 3, correctOptionIds: [], correctBoolean: true, expectedShortAnswer: null, rubric: null, explanation: 'True' },
  { questionId: 4, correctOptionIds: [], correctBoolean: null, expectedShortAnswer: 'Closure', rubric: 'Rubric', explanation: 'Exp' },
];

test('scores objective questions with negative marking and leaves short answer pending', () => {
  const res = evaluateAttemptSnapshot(sampleSnapshot, sampleKeys, [
    { questionId: 1, selectedOptionIds: [11], booleanAnswer: null, textAnswer: null }, // +2
    { questionId: 2, selectedOptionIds: [20], booleanAnswer: null, textAnswer: null }, // wrong partial -> -0.25 fallback
    { questionId: 3, selectedOptionIds: [], booleanAnswer: null, textAnswer: null }, // unanswered -> 0
    { questionId: 4, selectedOptionIds: [], booleanAnswer: null, textAnswer: 'Lexical scope retained' }, // pending
  ]);
  assert.equal(res.objectiveMarks, 1.75);
  assert.equal(res.correctCount, 1);
  assert.equal(res.incorrectCount, 1);
  assert.equal(res.unansweredCount, 1);
  assert.equal(res.pendingReviewCount, 1);
  assert.equal(res.evaluationStatus, 'needs_review');
  assert.equal(res.passed, false);
});

test('recalculates pass status after manual examiner review of short answer', () => {
  const res = evaluateAttemptSnapshot(
    sampleSnapshot,
    sampleKeys,
    [
      { questionId: 1, selectedOptionIds: [11], booleanAnswer: null, textAnswer: null }, // +2
      { questionId: 2, selectedOptionIds: [22, 20], booleanAnswer: null, textAnswer: null }, // exact set out of order -> +2
      { questionId: 3, selectedOptionIds: [], booleanAnswer: true, textAnswer: null }, // +1
      { questionId: 4, selectedOptionIds: [], booleanAnswer: null, textAnswer: 'Detailed answer' },
    ],
    [{ questionId: 4, awardedMarks: 3.5 }],
  );
  assert.equal(res.obtainedMarks, 8.5);
  assert.equal(res.pendingReviewCount, 0);
  assert.equal(res.evaluationStatus, 'completed');
  assert.equal(res.passed, true);
});

test('floors total marks at zero when negative penalties exceed correct answers', () => {
  const res = evaluateAttemptSnapshot(sampleSnapshot, sampleKeys, [
    { questionId: 1, selectedOptionIds: [10], booleanAnswer: null, textAnswer: null }, // -0.5
    { questionId: 3, selectedOptionIds: [], booleanAnswer: false, textAnswer: null }, // -0.25
  ]);
  assert.equal(res.objectiveMarks, -0.75);
  assert.equal(res.obtainedMarks, 0);
  assert.equal(res.percentage, 0);
});

test('enforces authoritative server deadline expiration check', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  assert.equal(isAttemptExpired(new Date('2026-12-19T11:59:59Z'), now), true);
  assert.equal(isAttemptExpired(new Date('2026-12-19T12:00:01Z'), now), false);
});

test('signs and verifies isolated Demo Mode tokens and rejects tampering', () => {
  const token = createDemoToken('candidate', 'visitor123');
  const verified = verifyDemoToken(token);
  assert.ok(verified);
  assert.equal(verified.role, 'candidate');
  assert.equal(verified.visitorKey, 'visitor123');

  const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  assert.equal(verifyDemoToken(tampered), null);
});

test('contains exact required 110 original demo questions across JS, HTML/CSS, Angular, and Git', () => {
  const all = [...DEMO_WEB_QUESTIONS, ...DEMO_FRAMEWORK_QUESTIONS];
  assert.equal(all.length, 110);
  assert.equal(all.filter((q) => q.subjectCode === 'JS').length, 30);
  assert.equal(all.filter((q) => q.subjectCode === 'HTMLCSS').length, 30);
  assert.equal(all.filter((q) => q.subjectCode === 'ANGULAR').length, 30);
  assert.equal(all.filter((q) => q.subjectCode === 'GIT').length, 20);
});

console.log(`\nAll ${passed} EXAMIFY tests passed.`);
