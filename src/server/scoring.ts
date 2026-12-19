import type {
  ExamSnapshotPayload,
  SnapshotPrivateKeyItem,
} from '../db/schema.ts';

export interface SavedAnswerInput {
  questionId: number;
  selectedOptionIds: number[];
  booleanAnswer: boolean | null;
  textAnswer: string | null;
}

export interface ManualReviewInput {
  questionId: number;
  awardedMarks: number;
}

export interface QuestionEvaluationDetail {
  questionId: number;
  type: 'single_mcq' | 'multi_mcq' | 'true_false' | 'short_answer';
  outcome: 'correct' | 'incorrect' | 'unanswered' | 'pending_review' | 'manually_graded';
  marksAwarded: number;
  maxMarks: number;
}

export interface EvaluationSummary {
  totalMarks: number;
  objectiveMarks: number;
  manualMarks: number;
  obtainedMarks: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  pendingReviewCount: number;
  percentage: number;
  passed: boolean;
  evaluationStatus: 'auto_graded' | 'needs_review' | 'completed';
  details: QuestionEvaluationDetail[];
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isAttemptExpired(deadlineAt: Date, now: Date = new Date()): boolean {
  return now.getTime() > deadlineAt.getTime();
}

export function isAnswerEmpty(
  type: 'single_mcq' | 'multi_mcq' | 'true_false' | 'short_answer',
  answer?: SavedAnswerInput,
): boolean {
  if (!answer) return true;
  if (type === 'single_mcq' || type === 'multi_mcq') {
    return !answer.selectedOptionIds || answer.selectedOptionIds.length === 0;
  }
  if (type === 'true_false') {
    return answer.booleanAnswer === null || answer.booleanAnswer === undefined;
  }
  if (type === 'short_answer') {
    return !answer.textAnswer || answer.textAnswer.trim().length === 0;
  }
  return true;
}

function setsEqual(a: number[], b: number[]): boolean {
  const uniqueA = Array.from(new Set(a)).sort((x, y) => x - y);
  const uniqueB = Array.from(new Set(b)).sort((x, y) => x - y);
  if (uniqueA.length !== uniqueB.length) return false;
  return uniqueA.every((val, idx) => val === uniqueB[idx]);
}

/**
 * Pure server-side evaluation function.
 * Computes marks exclusively from the immutable exam version snapshot and
 * private server-side answer keys.
 */
export function evaluateAttemptSnapshot(
  snapshot: ExamSnapshotPayload,
  privateKeys: SnapshotPrivateKeyItem[],
  answers: SavedAnswerInput[],
  manualReviews: ManualReviewInput[] = [],
): EvaluationSummary {
  const keyMap = new Map<number, SnapshotPrivateKeyItem>();
  for (const key of privateKeys) {
    keyMap.set(key.questionId, key);
  }

  const answerMap = new Map<number, SavedAnswerInput>();
  for (const ans of answers) {
    answerMap.set(ans.questionId, ans);
  }

  const manualMap = new Map<number, number>();
  for (const rev of manualReviews) {
    manualMap.set(rev.questionId, Number(rev.awardedMarks));
  }

  let totalMarks = 0;
  let objectiveMarks = 0;
  let manualMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let pendingReviewCount = 0;

  const details: QuestionEvaluationDetail[] = [];

  for (const q of snapshot.questions) {
    const qMarks = Number(q.marks) || 0;
    totalMarks += qMarks;
    const ans = answerMap.get(q.id);
    const key = keyMap.get(q.id);
    const penalty = snapshot.negativeMarkingEnabled
      ? Number(q.negativeMarks) > 0
        ? Number(q.negativeMarks)
        : Number(snapshot.negativeMarkingPerWrong) || 0
      : 0;

    if (q.type === 'short_answer') {
      if (manualMap.has(q.id)) {
        const awarded = Math.max(0, Math.min(qMarks, manualMap.get(q.id)!));
        manualMarks += awarded;
        if (awarded >= qMarks * 0.5 && awarded > 0) {
          correctCount += 1;
        } else if (awarded === 0 && isAnswerEmpty(q.type, ans)) {
          unansweredCount += 1;
        } else if (awarded === 0) {
          incorrectCount += 1;
        }
        details.push({
          questionId: q.id,
          type: q.type,
          outcome: 'manually_graded',
          marksAwarded: round2(awarded),
          maxMarks: round2(qMarks),
        });
      } else if (isAnswerEmpty(q.type, ans)) {
        unansweredCount += 1;
        details.push({
          questionId: q.id,
          type: q.type,
          outcome: 'unanswered',
          marksAwarded: 0,
          maxMarks: round2(qMarks),
        });
      } else {
        pendingReviewCount += 1;
        details.push({
          questionId: q.id,
          type: q.type,
          outcome: 'pending_review',
          marksAwarded: 0,
          maxMarks: round2(qMarks),
        });
      }
      continue;
    }

    if (isAnswerEmpty(q.type, ans)) {
      unansweredCount += 1;
      details.push({
        questionId: q.id,
        type: q.type,
        outcome: 'unanswered',
        marksAwarded: 0,
        maxMarks: round2(qMarks),
      });
      continue;
    }

    let isCorrect = false;
    if (key) {
      if (q.type === 'single_mcq' || q.type === 'multi_mcq') {
        isCorrect = setsEqual(ans!.selectedOptionIds, key.correctOptionIds || []);
      } else if (q.type === 'true_false') {
        isCorrect = ans!.booleanAnswer === key.correctBoolean;
      }
    }

    if (isCorrect) {
      objectiveMarks += qMarks;
      correctCount += 1;
      details.push({
        questionId: q.id,
        type: q.type,
        outcome: 'correct',
        marksAwarded: round2(qMarks),
        maxMarks: round2(qMarks),
      });
    } else {
      const deducted = round2(-Math.abs(penalty));
      objectiveMarks += deducted;
      incorrectCount += 1;
      details.push({
        questionId: q.id,
        type: q.type,
        outcome: 'incorrect',
        marksAwarded: deducted,
        maxMarks: round2(qMarks),
      });
    }
  }

  const effectiveTotal = snapshot.totalMarks > 0 ? Number(snapshot.totalMarks) : totalMarks;
  const rawObtained = round2(objectiveMarks + manualMarks);
  // Floor total score at 0 to avoid negative final exam marks while keeping per-question breakdown intact
  const obtainedMarks = Math.max(0, rawObtained);
  const percentage = effectiveTotal > 0 ? round2((obtainedMarks / effectiveTotal) * 100) : 0;
  const passed = pendingReviewCount === 0 && obtainedMarks >= Number(snapshot.passingMarks || 0);
  const evaluationStatus: 'auto_graded' | 'needs_review' | 'completed' =
    pendingReviewCount > 0 ? 'needs_review' : manualReviews.length > 0 ? 'completed' : 'auto_graded';

  return {
    totalMarks: round2(effectiveTotal),
    objectiveMarks: round2(objectiveMarks),
    manualMarks: round2(manualMarks),
    obtainedMarks: round2(obtainedMarks),
    correctCount,
    incorrectCount,
    unansweredCount,
    pendingReviewCount,
    percentage: Math.max(0, Math.min(100, percentage)),
    passed,
    evaluationStatus,
    details,
  };
}
