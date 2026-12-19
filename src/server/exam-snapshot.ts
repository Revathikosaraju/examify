import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  examQuestions,
  exams,
  examVersions,
  privateAnswerKeys,
  questionOptions,
  questions,
  subjects,
  topics,
  type ExamSnapshotPayload,
  type SnapshotPrivateKeyItem,
  type SnapshotQuestionItem,
} from '../db/schema.ts';

export async function buildAndSaveExamVersion(
  examId: number,
  createdByProfileId: number | null,
  versionNumber: number,
) {
  const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
  if (!exam) throw new Error('Exam not found.');

  const links = await db
    .select()
    .from(examQuestions)
    .where(eq(examQuestions.examId, examId))
    .orderBy(asc(examQuestions.sortOrder), asc(examQuestions.id));

  if (links.length === 0) {
    throw new Error('Add at least one question before publishing this exam.');
  }

  const questionIds = links.map((l) => l.questionId);
  const qRows = await db
    .select()
    .from(questions)
    .where(inArray(questions.id, questionIds));

  const qMap = new Map(qRows.map((q) => [q.id, q]));

  const subjectIds = Array.from(new Set(qRows.map((q) => q.subjectId)));
  const subjectRows = subjectIds.length
    ? await db.select().from(subjects).where(inArray(subjects.id, subjectIds))
    : [];
  const subjectMap = new Map(subjectRows.map((s) => [s.id, s.name]));

  const topicIds = Array.from(new Set(qRows.map((q) => q.topicId).filter((v): v is number => v !== null)));
  const topicRows = topicIds.length
    ? await db.select().from(topics).where(inArray(topics.id, topicIds))
    : [];
  const topicMap = new Map(topicRows.map((t) => [t.id, t.name]));

  const optRows = await db
    .select()
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, questionIds))
    .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id));

  const optsByQ = new Map<number, typeof optRows>();
  for (const opt of optRows) {
    const arr = optsByQ.get(opt.questionId) || [];
    arr.push(opt);
    optsByQ.set(opt.questionId, arr);
  }

  const keyRows = await db
    .select()
    .from(privateAnswerKeys)
    .where(inArray(privateAnswerKeys.questionId, questionIds));
  const keyMap = new Map(keyRows.map((k) => [k.questionId, k]));

  const snapshotQuestions: SnapshotQuestionItem[] = [];
  const privateKeys: SnapshotPrivateKeyItem[] = [];
  let computedTotal = 0;

  for (const link of links) {
    const q = qMap.get(link.questionId);
    if (!q) continue;
    const marks = link.marksOverride !== null ? Number(link.marksOverride) : Number(q.marks);
    computedTotal += marks;

    const opts = (optsByQ.get(q.id) || []).map((o) => ({
      id: o.id,
      label: o.label,
      content: o.content,
      sortOrder: o.sortOrder,
    }));

    snapshotQuestions.push({
      id: q.id,
      subjectId: q.subjectId,
      subjectName: subjectMap.get(q.subjectId) || 'General',
      topicId: q.topicId,
      topicName: q.topicId ? topicMap.get(q.topicId) || null : null,
      type: q.type,
      prompt: q.prompt,
      codeSnippet: q.codeSnippet,
      imageUrl: q.imageUrl,
      difficulty: q.difficulty,
      marks,
      negativeMarks: Number(q.negativeMarks),
      options: opts,
    });

    const key = keyMap.get(q.id);
    privateKeys.push({
      questionId: q.id,
      correctOptionIds: key?.correctOptionIds || [],
      correctBoolean: key?.correctBoolean ?? null,
      expectedShortAnswer: key?.expectedShortAnswer ?? null,
      rubric: key?.rubric ?? null,
      explanation: key?.explanation || '',
    });
  }

  const snapshotPayload: ExamSnapshotPayload = {
    title: exam.title,
    description: exam.description,
    instructions: exam.instructions,
    durationMinutes: exam.durationMinutes,
    totalMarks: computedTotal,
    passingMarks: Math.min(Number(exam.passingMarks), computedTotal),
    negativeMarkingEnabled: exam.negativeMarkingEnabled,
    negativeMarkingPerWrong: Number(exam.negativeMarkingPerWrong),
    randomizeQuestions: exam.randomizeQuestions,
    randomizeOptions: exam.randomizeOptions,
    revealAnswers: exam.revealAnswers,
    revealExplanations: exam.revealExplanations,
    resultPolicy: exam.resultPolicy,
    questions: snapshotQuestions,
  };

  const [existingVersion] = await db
    .select()
    .from(examVersions)
    .where(and(eq(examVersions.examId, examId), eq(examVersions.versionNumber, versionNumber)))
    .limit(1);

  if (existingVersion) {
    const [updated] = await db
      .update(examVersions)
      .set({
        snapshotJson: snapshotPayload,
        privateKeysJson: privateKeys,
      })
      .where(eq(examVersions.id, existingVersion.id))
      .returning();
    return { version: updated, totalMarks: computedTotal };
  }

  const [created] = await db
    .insert(examVersions)
    .values({
      examId,
      versionNumber,
      snapshotJson: snapshotPayload,
      privateKeysJson: privateKeys,
      createdBy: createdByProfileId,
    })
    .returning();

  await db
    .update(exams)
    .set({
      totalMarks: computedTotal.toFixed(2),
      currentVersionNumber: versionNumber,
      updatedAt: new Date(),
    })
    .where(eq(exams.id, examId));

  return { version: created, totalMarks: computedTotal };
}
