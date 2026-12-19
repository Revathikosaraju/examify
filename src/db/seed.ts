import 'dotenv/config';
import { and, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  attemptAnswers,
  attempts,
  auditLogs,
  candidateAssignments,
  examQuestions,
  exams,
  examVersions,
  institutions,
  manualReviews,
  memberships,
  notifications,
  privateAnswerKeys,
  profiles,
  questionOptions,
  questions,
  results,
  subjects,
  topics,
} from './schema.ts';
import { DEMO_WEB_QUESTIONS } from './demo-questions-web.ts';
import { DEMO_FRAMEWORK_QUESTIONS } from './demo-questions-frameworks.ts';
import { buildAndSaveExamVersion } from '../server/exam-snapshot.ts';
import { evaluateAttemptSnapshot } from '../server/scoring.ts';

const ALL_DEMO_QUESTIONS = [...DEMO_WEB_QUESTIONS, ...DEMO_FRAMEWORK_QUESTIONS];
const LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

export async function seedDemoData() {
  // Check if already seeded idempotently
  const [existingInst] = await db
    .select()
    .from(institutions)
    .where(eq(institutions.slug, 'northbridge-demo'))
    .limit(1);

  if (existingInst) {
    const existingQuestions = await db
      .select({ id: questions.id })
      .from(questions)
      .where(and(eq(questions.institutionId, existingInst.id), eq(questions.isDemo, true)));
    if (existingQuestions.length >= 110) {
      return { seeded: false, institutionId: existingInst.id, questionCount: existingQuestions.length };
    }
  }

  // 1. Institution
  let inst = existingInst;
  if (!inst) {
    const [created] = await db
      .insert(institutions)
      .values({
        name: 'Northbridge Institute of Technology',
        slug: 'northbridge-demo',
        code: 'NBIT-DEMO',
        description: 'Isolated public practice institution with 110 original web engineering questions, sample exams, and fictional candidate evaluations.',
        isDemo: true,
      })
      .returning();
    inst = created;
  }

  // 2. Profiles: Admin, Examiner, 6 Fictional Candidates
  const upsertProfile = async (data: {
    uid: string;
    email: string;
    fullName: string;
    avatarUrl: string | null;
    role: 'admin' | 'examiner' | 'candidate';
    department: string;
    studentCode: string;
  }) => {
    const [existing] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, data.uid))
      .limit(1);
    if (existing) return existing;

    const [created] = await db
      .insert(profiles)
      .values({
        uid: data.uid,
        email: data.email,
        fullName: data.fullName,
        avatarUrl: data.avatarUrl,
        institutionId: inst.id,
        role: data.role,
        department: data.department,
        studentCode: data.studentCode,
        isDemo: true,
      })
      .returning();

    await db
      .insert(memberships)
      .values({
        profileId: created.id,
        institutionId: inst.id,
        role: data.role,
        status: 'active',
      })
      .onConflictDoNothing();

    return created;
  };

  const admin = await upsertProfile({
    uid: 'demo-admin-nair',
    email: 'elena.nair@demo.examify.edu',
    fullName: 'Dr. Elena Nair',
    avatarUrl: '/src/assets/images/avatar_admin_dean_1797673697506.jpg',
    role: 'admin',
    department: 'Academic Assessment Office',
    studentCode: 'ADM-001',
  });

  const examiner = await upsertProfile({
    uid: 'demo-examiner-chen',
    email: 'david.chen@demo.examify.edu',
    fullName: 'Prof. David Chen',
    avatarUrl: '/src/assets/images/avatar_examiner_prof_1797673696558.jpg',
    role: 'examiner',
    department: 'Computer Science & Web Systems',
    studentCode: 'FAC-104',
  });

  const candidateSpecs = [
    { uid: 'demo-cand-aarav', email: 'aarav.sharma@demo.examify.edu', fullName: 'Aarav Sharma', code: 'CS-2601', dept: 'Software Engineering' },
    { uid: 'demo-cand-sophia', email: 'sophia.miller@demo.examify.edu', fullName: 'Sophia Miller', code: 'CS-2602', dept: 'Computer Science' },
    { uid: 'demo-cand-liam', email: 'liam.okafor@demo.examify.edu', fullName: 'Liam Okafor', code: 'CS-2603', dept: 'Frontend Systems' },
    { uid: 'demo-cand-hana', email: 'hana.watanabe@demo.examify.edu', fullName: 'Hana Watanabe', code: 'CS-2604', dept: 'Software Engineering' },
    { uid: 'demo-cand-lucas', email: 'lucas.fernandez@demo.examify.edu', fullName: 'Lucas Fernandez', code: 'CS-2605', dept: 'Information Systems' },
    { uid: 'demo-cand-priya', email: 'priya.reddy@demo.examify.edu', fullName: 'Priya Reddy', code: 'CS-2606', dept: 'Computer Science' },
  ];

  const fictionalCandidates: (typeof profiles.$inferSelect)[] = [];
  for (const spec of candidateSpecs) {
    const p = await upsertProfile({
      uid: spec.uid,
      email: spec.email,
      fullName: spec.fullName,
      avatarUrl: null,
      role: 'candidate',
      department: spec.dept,
      studentCode: spec.code,
    });
    fictionalCandidates.push(p);
  }

  // 3. Subjects
  const subjectDefs = [
    { code: 'JS', name: 'JavaScript', description: 'Modern ECMAScript, closures, async event loop, data structures, and ES modules.' },
    { code: 'HTMLCSS', name: 'HTML/CSS', description: 'Semantic markup, accessibility, CSS Grid/Flexbox, cascade, and responsive layout.' },
    { code: 'ANGULAR', name: 'Angular', description: 'Standalone components, Signals, dependency injection, RxJS, routing, and reactive forms.' },
    { code: 'GIT', name: 'Git', description: 'Core version control workflows, branching, rebasing, recovery, and security hygiene.' },
  ];

  const subjectByCode = new Map<string, number>();
  for (const def of subjectDefs) {
    const [existing] = await db
      .select()
      .from(subjects)
      .where(and(eq(subjects.institutionId, inst.id), eq(subjects.code, def.code)))
      .limit(1);
    if (existing) {
      subjectByCode.set(def.code, existing.id);
    } else {
      const [created] = await db
        .insert(subjects)
        .values({
          institutionId: inst.id,
          code: def.code,
          name: def.name,
          description: def.description,
          isDemo: true,
        })
        .returning();
      subjectByCode.set(def.code, created.id);
    }
  }

  // 4. Topics & 110 Questions
  const topicByKey = new Map<string, number>();
  const insertedQuestionsBySubject = new Map<string, number[]>();

  for (const qSeed of ALL_DEMO_QUESTIONS) {
    const subjectId = subjectByCode.get(qSeed.subjectCode)!;
    const topicKey = `${qSeed.subjectCode}::${qSeed.topicName}`;
    let topicId = topicByKey.get(topicKey);
    if (!topicId) {
      const [existingTopic] = await db
        .select()
        .from(topics)
        .where(and(eq(topics.subjectId, subjectId), eq(topics.name, qSeed.topicName)))
        .limit(1);
      if (existingTopic) {
        topicId = existingTopic.id;
      } else {
        const [createdTopic] = await db
          .insert(topics)
          .values({
            institutionId: inst.id,
            subjectId,
            name: qSeed.topicName,
            description: `${qSeed.topicName} concepts`,
          })
          .returning();
        topicId = createdTopic.id;
      }
      topicByKey.set(topicKey, topicId);
    }

    const [createdQ] = await db
      .insert(questions)
      .values({
        institutionId: inst.id,
        subjectId,
        topicId,
        createdBy: examiner.id,
        type: qSeed.type,
        prompt: qSeed.prompt,
        codeSnippet: qSeed.codeSnippet ?? null,
        difficulty: qSeed.difficulty,
        marks: qSeed.marks.toFixed(2),
        negativeMarks: qSeed.negativeMarks.toFixed(2),
        status: 'published',
        isDemo: true,
      })
      .returning();

    const list = insertedQuestionsBySubject.get(qSeed.subjectCode) || [];
    list.push(createdQ.id);
    insertedQuestionsBySubject.set(qSeed.subjectCode, list);

    const correctOptionIds: number[] = [];
    if (qSeed.options && qSeed.options.length > 0) {
      for (let i = 0; i < qSeed.options.length; i++) {
        const [opt] = await db
          .insert(questionOptions)
          .values({
            questionId: createdQ.id,
            label: LABELS[i] || String(i + 1),
            content: qSeed.options[i],
            sortOrder: i,
          })
          .returning();
        if (qSeed.correctIndices?.includes(i)) {
          correctOptionIds.push(opt.id);
        }
      }
    }

    await db.insert(privateAnswerKeys).values({
      questionId: createdQ.id,
      correctOptionIds,
      correctBoolean: qSeed.correctBoolean ?? null,
      expectedShortAnswer: qSeed.expectedShortAnswer ?? null,
      rubric: qSeed.rubric ?? null,
      explanation: qSeed.explanation,
    });
  }

  // 5. Three sample published exams with immutable snapshots
  const now = new Date();
  const pastStart = new Date(now.getTime() - 1000 * 60 * 60 * 24 * 7);
  const futureEnd = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 180);

  const jsIds = insertedQuestionsBySubject.get('JS') || [];
  const htmlCssIds = insertedQuestionsBySubject.get('HTMLCSS') || [];
  const angularIds = insertedQuestionsBySubject.get('ANGULAR') || [];
  const gitIds = insertedQuestionsBySubject.get('GIT') || [];

  const createExam = async (cfg: {
    title: string;
    description: string;
    instructions: string;
    subjectCode: string;
    durationMinutes: number;
    passingRatio: number;
    negativeMarkingEnabled: boolean;
    negativeMarkingPerWrong: number;
    resultPolicy: 'immediate' | 'manual';
    questionIds: number[];
    randomizeQuestions: boolean;
    randomizeOptions: boolean;
  }) => {
    const [exam] = await db
      .insert(exams)
      .values({
        institutionId: inst.id,
        subjectId: subjectByCode.get(cfg.subjectCode) ?? null,
        createdBy: examiner.id,
        title: cfg.title,
        description: cfg.description,
        instructions: cfg.instructions,
        durationMinutes: cfg.durationMinutes,
        startsAt: pastStart,
        endsAt: futureEnd,
        totalMarks: '0.00',
        passingMarks: '0.00',
        negativeMarkingEnabled: cfg.negativeMarkingEnabled,
        negativeMarkingPerWrong: cfg.negativeMarkingPerWrong.toFixed(2),
        randomizeQuestions: cfg.randomizeQuestions,
        randomizeOptions: cfg.randomizeOptions,
        maxAttempts: 3,
        visibility: 'public',
        resultPolicy: cfg.resultPolicy,
        revealAnswers: true,
        revealExplanations: true,
        status: 'published',
        publishedAt: pastStart,
        isDemo: true,
      })
      .returning();

    for (let i = 0; i < cfg.questionIds.length; i++) {
      await db.insert(examQuestions).values({
        examId: exam.id,
        questionId: cfg.questionIds[i],
        sortOrder: i,
      });
    }

    const { version, totalMarks } = await buildAndSaveExamVersion(exam.id, examiner.id, 1);
    const passingMarks = Math.round(totalMarks * cfg.passingRatio * 100) / 100;

    await db
      .update(exams)
      .set({ passingMarks: passingMarks.toFixed(2) })
      .where(eq(exams.id, exam.id));

    await buildAndSaveExamVersion(exam.id, examiner.id, 1);

    for (const c of fictionalCandidates) {
      await db
        .insert(candidateAssignments)
        .values({
          examId: exam.id,
          candidateProfileId: c.id,
          assignedBy: examiner.id,
        })
        .onConflictDoNothing();
    }

    return { exam, versionId: version.id, passingMarks, totalMarks };
  };

  const exam1 = await createExam({
    title: 'Modern JavaScript Foundations',
    description: 'Assess core ECMAScript mastery across closures, async event loop, data types, arrays, and ES modules.',
    instructions: 'Read every snippet carefully before answering. Negative marking applies (-0.25 per incorrect objective answer). Unanswered questions carry zero penalty. Your timer is authoritative on the server and continues across browser refreshes.',
    subjectCode: 'JS',
    durationMinutes: 25,
    passingRatio: 0.5,
    negativeMarkingEnabled: true,
    negativeMarkingPerWrong: 0.25,
    resultPolicy: 'immediate',
    questionIds: jsIds.slice(0, 15),
    randomizeQuestions: false,
    randomizeOptions: false,
  });

  const exam2 = await createExam({
    title: 'Frontend Architecture: HTML, CSS & Angular',
    description: 'Comprehensive assessment covering semantic HTML, Grid/Flexbox layouts, Signals, RxJS, and accessibility with short-answer review.',
    instructions: 'Includes single-choice, multiple-select, true/false, and written short-answer questions reviewed by an examiner. Autosave keeps every change synced automatically.',
    subjectCode: 'ANGULAR',
    durationMinutes: 30,
    passingRatio: 0.55,
    negativeMarkingEnabled: false,
    negativeMarkingPerWrong: 0,
    resultPolicy: 'manual',
    questionIds: [...htmlCssIds.slice(0, 8), ...angularIds.slice(0, 10)],
    randomizeQuestions: false,
    randomizeOptions: false,
  });

  const exam3 = await createExam({
    title: 'Version Control & Collaboration with Git',
    description: 'Practical evaluation of branching, rebasing, safe history recovery, conflict resolution, and repository security hygiene.',
    instructions: 'Select the best answer for each question. Immediate scoring and detailed explanations are shown right after submission.',
    subjectCode: 'GIT',
    durationMinutes: 20,
    passingRatio: 0.6,
    negativeMarkingEnabled: true,
    negativeMarkingPerWrong: 0.25,
    resultPolicy: 'immediate',
    questionIds: gitIds.slice(0, 12),
    randomizeQuestions: true,
    randomizeOptions: false,
  });

  // 6. Seed completed realistic attempts & results for fictional candidates
  const seedAttempt = async (
    examBundle: Awaited<ReturnType<typeof createExam>>,
    candidateId: number,
    accuracy: number,
    daysAgo: number,
    options: { publish: boolean; reviewShortAnswers: boolean },
  ) => {
    const [ver] = await db
      .select()
      .from(examVersions)
      .where(eq(examVersions.id, examBundle.versionId))
      .limit(1);
    if (!ver) return;

    const snapshot = ver.snapshotJson;
    const keys = ver.privateKeysJson;
    const keyMap = new Map(keys.map((k) => [k.questionId, k]));

    const startedAt = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
    const deadlineAt = new Date(startedAt.getTime() + snapshot.durationMinutes * 60 * 1000);
    const submittedAt = new Date(startedAt.getTime() + Math.floor(snapshot.durationMinutes * 0.72) * 60 * 1000);

    const [attempt] = await db
      .insert(attempts)
      .values({
        examId: examBundle.exam.id,
        examVersionId: ver.id,
        candidateProfileId: candidateId,
        attemptNumber: 1,
        status: options.reviewShortAnswers ? 'evaluated' : 'submitted',
        startedAt,
        deadlineAt,
        submittedAt,
        questionOrderJson: snapshot.questions.map((q) => q.id),
        optionOrderJson: {},
        isDemo: true,
      })
      .returning();

    const savedInputs = [];
    const manualInputs = [];

    for (let i = 0; i < snapshot.questions.length; i++) {
      const q = snapshot.questions[i];
      const key = keyMap.get(q.id)!;
      // Deterministic pseudo-random outcome based on accuracy & candidate/question index
      const seedVal = ((candidateId * 31 + i * 17 + examBundle.exam.id * 7) % 100) / 100;
      const shouldBeRight = seedVal < accuracy;
      const shouldSkip = seedVal > 0.92;

      let selectedOptionIds: number[] = [];
      let booleanAnswer: boolean | null = null;
      let textAnswer: string | null = null;

      if (!shouldSkip) {
        if (q.type === 'single_mcq') {
          if (shouldBeRight) {
            selectedOptionIds = key.correctOptionIds.slice(0, 1);
          } else {
            const wrong = q.options.find((o) => !key.correctOptionIds.includes(o.id));
            selectedOptionIds = wrong ? [wrong.id] : [];
          }
        } else if (q.type === 'multi_mcq') {
          if (shouldBeRight) {
            selectedOptionIds = key.correctOptionIds;
          } else {
            selectedOptionIds = q.options[0] ? [q.options[0].id] : [];
          }
        } else if (q.type === 'true_false') {
          booleanAnswer = shouldBeRight ? key.correctBoolean : !key.correctBoolean;
        } else if (q.type === 'short_answer') {
          textAnswer =
            key.expectedShortAnswer
              ? `In practice, ${key.expectedShortAnswer.slice(0, 140)}`
              : 'It enables cleaner component architecture and predictable state updates.';
        }
      }

      await db.insert(attemptAnswers).values({
        attemptId: attempt.id,
        questionId: q.id,
        selectedOptionIds,
        booleanAnswer,
        textAnswer,
        markedForReview: i % 5 === 0,
        answeredAt: shouldSkip ? null : submittedAt,
        updatedAt: submittedAt,
      });

      savedInputs.push({ questionId: q.id, selectedOptionIds, booleanAnswer, textAnswer });
      if (q.type === 'short_answer' && options.reviewShortAnswers && textAnswer) {
        const awarded = Math.round(q.marks * (accuracy > 0.7 ? 0.9 : 0.65) * 2) / 2;
        manualInputs.push({ questionId: q.id, awardedMarks: awarded });
      }
    }

    const summary = evaluateAttemptSnapshot(snapshot, keys, savedInputs, manualInputs);

    const [resultRow] = await db
      .insert(results)
      .values({
        attemptId: attempt.id,
        examId: examBundle.exam.id,
        candidateProfileId: candidateId,
        totalMarks: summary.totalMarks.toFixed(2),
        obtainedMarks: summary.obtainedMarks.toFixed(2),
        objectiveMarks: summary.objectiveMarks.toFixed(2),
        manualMarks: summary.manualMarks.toFixed(2),
        correctCount: summary.correctCount,
        incorrectCount: summary.incorrectCount,
        unansweredCount: summary.unansweredCount,
        pendingReviewCount: summary.pendingReviewCount,
        percentage: summary.percentage.toFixed(2),
        passed: summary.passed,
        evaluationStatus: summary.evaluationStatus,
        isPublished: options.publish && summary.pendingReviewCount === 0,
        publishedAt: options.publish && summary.pendingReviewCount === 0 ? submittedAt : null,
        publishedBy: options.publish && summary.pendingReviewCount === 0 ? examiner.id : null,
        evaluatedAt: submittedAt,
      })
      .returning();

    for (const rev of manualInputs) {
      const q = snapshot.questions.find((item) => item.id === rev.questionId);
      await db.insert(manualReviews).values({
        attemptId: attempt.id,
        resultId: resultRow.id,
        questionId: rev.questionId,
        reviewerProfileId: examiner.id,
        awardedMarks: rev.awardedMarks.toFixed(2),
        maxMarks: (q?.marks ?? 4).toFixed(2),
        feedback: 'Clear explanation covering the core distinction with a relevant engineering example.',
        reviewedAt: submittedAt,
      });
    }
  };

  // Seed 6 attempts for Exam 1, 4 for Exam 2 (2 pending manual review!), 5 for Exam 3
  const accuracies = [0.88, 0.76, 0.62, 0.92, 0.48, 0.71];
  for (let i = 0; i < fictionalCandidates.length; i++) {
    await seedAttempt(exam1, fictionalCandidates[i].id, accuracies[i], 6 - i, {
      publish: true,
      reviewShortAnswers: true,
    });
  }
  for (let i = 0; i < 4; i++) {
    await seedAttempt(exam2, fictionalCandidates[i].id, accuracies[(i + 1) % 6], 4 - i, {
      publish: i < 2,
      reviewShortAnswers: i < 2, // last 2 remain pending manual review for examiners!
    });
  }
  for (let i = 0; i < 5; i++) {
    await seedAttempt(exam3, fictionalCandidates[i].id, accuracies[(i + 2) % 6], 5 - i, {
      publish: true,
      reviewShortAnswers: true,
    });
  }

  // Notifications & Audit logs
  await db.insert(notifications).values([
    {
      profileId: examiner.id,
      institutionId: inst.id,
      title: 'Manual reviews awaiting evaluation',
      message: '2 candidate submissions for Frontend Architecture: HTML, CSS & Angular contain short-answer questions ready for grading.',
      type: 'review_completed',
      read: false,
    },
    {
      profileId: admin.id,
      institutionId: inst.id,
      title: 'Exam cohort published',
      message: 'Modern JavaScript Foundations results are now published for 6 candidates.',
      type: 'results_published',
      read: false,
    },
  ]);

  await db.insert(auditLogs).values([
    {
      institutionId: inst.id,
      actorProfileId: admin.id,
      action: 'institution.initialized',
      entityType: 'institution',
      entityId: String(inst.id),
      metadata: { name: inst.name, questionBankCount: ALL_DEMO_QUESTIONS.length },
    },
    {
      institutionId: inst.id,
      actorProfileId: examiner.id,
      action: 'exam.published',
      entityType: 'exam',
      entityId: String(exam1.exam.id),
      metadata: { title: exam1.exam.title, version: 1 },
    },
    {
      institutionId: inst.id,
      actorProfileId: examiner.id,
      action: 'exam.published',
      entityType: 'exam',
      entityId: String(exam2.exam.id),
      metadata: { title: exam2.exam.title, version: 1 },
    },
    {
      institutionId: inst.id,
      actorProfileId: examiner.id,
      action: 'exam.published',
      entityType: 'exam',
      entityId: String(exam3.exam.id),
      metadata: { title: exam3.exam.title, version: 1 },
    },
  ]);

  return { seeded: true, institutionId: inst.id, questionCount: ALL_DEMO_QUESTIONS.length };
}
