import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attemptAnswers,
  attempts,
  auditLogs,
  candidateAssignments,
  examQuestions,
  exams,
  examVersions,
  institutions,
  invitations,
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
} from '../db/schema.ts';
import { seedDemoData } from '../db/seed.ts';
import {
  createDemoToken,
  requireAuth,
  requireRoles,
  type AuthRequest,
} from './auth.ts';
import { buildAndSaveExamVersion } from './exam-snapshot.ts';
import { evaluateAttemptSnapshot, isAttemptExpired } from './scoring.ts';

export const apiRouter = Router();

let demoSeedPromise: Promise<unknown> | null = null;
async function ensureDemoSeeded() {
  if (!demoSeedPromise) {
    demoSeedPromise = seedDemoData().catch((err) => {
      demoSeedPromise = null;
      throw err;
    });
  }
  await demoSeedPromise;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const escaped = raw.replace(/"/g, '""');
  return `"${escaped}"`;
}

async function logAudit(
  institutionId: number | null,
  actorProfileId: number | null,
  action: string,
  entityType: string,
  entityId: string | number,
  metadata: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      institutionId,
      actorProfileId,
      action,
      entityType,
      entityId: String(entityId),
      metadata,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

async function finalizeAttempt(attemptId: number, statusOverride: 'submitted' | 'expired') {
  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
  if (!attempt) throw new Error('Attempt not found.');

  // Idempotency: return existing result if already finalized
  const [existingResult] = await db
    .select()
    .from(results)
    .where(eq(results.attemptId, attemptId))
    .limit(1);

  if (existingResult && attempt.status !== 'in_progress') {
    return { attempt, result: existingResult, alreadySubmitted: true };
  }

  const [version] = await db
    .select()
    .from(examVersions)
    .where(eq(examVersions.id, attempt.examVersionId))
    .limit(1);
  if (!version) throw new Error('Exam version snapshot not found.');

  const savedAnswers = await db
    .select()
    .from(attemptAnswers)
    .where(eq(attemptAnswers.attemptId, attemptId));

  const existingReviews = await db
    .select()
    .from(manualReviews)
    .where(eq(manualReviews.attemptId, attemptId));

  const summary = evaluateAttemptSnapshot(
    version.snapshotJson,
    version.privateKeysJson,
    savedAnswers.map((a) => ({
      questionId: a.questionId,
      selectedOptionIds: a.selectedOptionIds || [],
      booleanAnswer: a.booleanAnswer ?? null,
      textAnswer: a.textAnswer ?? null,
    })),
    existingReviews.map((r) => ({
      questionId: r.questionId,
      awardedMarks: Number(r.awardedMarks),
    })),
  );

  const now = new Date();
  const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1);
  const autoPublish =
    exam?.resultPolicy === 'immediate' && summary.pendingReviewCount === 0;

  const finalStatus: 'submitted' | 'expired' | 'evaluated' =
    summary.pendingReviewCount === 0 ? (statusOverride === 'expired' ? 'expired' : 'evaluated') : statusOverride;

  const [updatedAttempt] = await db
    .update(attempts)
    .set({
      status: finalStatus,
      submittedAt: attempt.submittedAt ?? now,
    })
    .where(eq(attempts.id, attemptId))
    .returning();

  let resultRow = existingResult;
  if (!resultRow) {
    const inserted = await db
      .insert(results)
      .values({
        attemptId: attempt.id,
        examId: attempt.examId,
        candidateProfileId: attempt.candidateProfileId,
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
        isPublished: autoPublish,
        publishedAt: autoPublish ? now : null,
        evaluatedAt: now,
      })
      .onConflictDoNothing()
      .returning();

    resultRow = inserted[0];
    if (!resultRow) {
      const [refetched] = await db
        .select()
        .from(results)
        .where(eq(results.attemptId, attemptId))
        .limit(1);
      resultRow = refetched;
    }
  }

  return { attempt: updatedAttempt, result: resultRow, alreadySubmitted: false, summary };
}

// ===================== PUBLIC & DEMO AUTH ROUTES =====================

apiRouter.get('/public/overview', async (_req, res) => {
  try {
    await ensureDemoSeeded();
    const [demoInst] = await db
      .select()
      .from(institutions)
      .where(eq(institutions.isDemo, true))
      .limit(1);

    if (!demoInst) {
      res.json({ questionCount: 110, examCount: 3, subjects: [] });
      return;
    }

    const subjRows = await db
      .select({ id: subjects.id, name: subjects.name, code: subjects.code, description: subjects.description })
      .from(subjects)
      .where(eq(subjects.institutionId, demoInst.id))
      .orderBy(asc(subjects.id));

    const qCounts = await db
      .select({ subjectId: questions.subjectId, count: sql<number>`count(*)::int` })
      .from(questions)
      .where(eq(questions.institutionId, demoInst.id))
      .groupBy(questions.subjectId);

    const countMap = new Map(qCounts.map((r) => [r.subjectId, Number(r.count)]));
    const demoExams = await db
      .select({
        id: exams.id,
        title: exams.title,
        description: exams.description,
        durationMinutes: exams.durationMinutes,
        totalMarks: exams.totalMarks,
        negativeMarkingEnabled: exams.negativeMarkingEnabled,
      })
      .from(exams)
      .where(and(eq(exams.institutionId, demoInst.id), eq(exams.status, 'published')))
      .orderBy(asc(exams.id));

    const totalQuestions = Array.from(countMap.values()).reduce((a, b) => a + b, 0);

    res.json({
      institutionName: demoInst.name,
      questionCount: totalQuestions,
      examCount: demoExams.length,
      subjects: subjRows.map((s) => ({ ...s, questionCount: countMap.get(s.id) || 0 })),
      sampleExams: demoExams,
    });
  } catch (err) {
    console.error('Public overview error:', err);
    res.status(500).json({ error: 'Failed to load public overview.' });
  }
});

const demoSessionSchema = z.object({
  role: z.enum(['admin', 'examiner', 'candidate']),
  visitorKey: z.string().min(4).max(40).optional(),
});

apiRouter.post('/demo/session', async (req, res) => {
  try {
    await ensureDemoSeeded();
    const parsed = demoSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select a valid demo role.' });
      return;
    }

    const visitorKey =
      parsed.data.visitorKey?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) ||
      crypto.randomBytes(6).toString('hex');

    const token = createDemoToken(parsed.data.role, visitorKey);
    res.json({ token, role: parsed.data.role, visitorKey });
  } catch (err) {
    console.error('Demo session creation failed:', err);
    res.status(500).json({ error: 'Unable to start demo session.' });
  }
});

// ===================== AUTHENTICATED PROFILE & INSTITUTION =====================

apiRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const s = req.session!;
    const unreadNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.profileId, s.id))
      .orderBy(desc(notifications.createdAt))
      .limit(20);

    res.json({
      profile: s,
      notifications: unreadNotifs,
    });
  } catch (err) {
    console.error('GET /me error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

apiRouter.patch('/me', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    department: z.string().max(120).optional(),
    studentCode: z.string().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details.' });
    return;
  }

  try {
    const s = req.session!;
    const [updated] = await db
      .update(profiles)
      .set({
        ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
        ...(parsed.data.department !== undefined ? { department: parsed.data.department } : {}),
        ...(parsed.data.studentCode !== undefined ? { studentCode: parsed.data.studentCode } : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, s.id))
      .returning();

    res.json({ profile: { ...s, fullName: updated.fullName, department: updated.department, studentCode: updated.studentCode } });
  } catch (err) {
    console.error('PATCH /me error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

apiRouter.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const notifId = Number(req.params.id);
  if (!Number.isInteger(notifId)) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  try {
    await db
      .update(notifications)
      .set({ read: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.profileId, req.session!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

apiRouter.post('/institutions', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  if (s.isDemo) {
    res.status(403).json({ error: 'Creating new institutions is disabled in Demo Mode.' });
    return;
  }

  const schema = z.object({
    name: z.string().min(3).max(120),
    code: z.string().min(2).max(20),
    description: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid institution name and short code.' });
    return;
  }

  try {
    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${crypto.randomBytes(2).toString('hex')}`;
    const code = parsed.data.code.toUpperCase().replace(/[^A-Z0-9-]/g, '');

    const [inst] = await db
      .insert(institutions)
      .values({
        name: parsed.data.name.trim(),
        slug,
        code,
        description: parsed.data.description?.trim() || '',
        isDemo: false,
      })
      .returning();

    await db
      .update(profiles)
      .set({ institutionId: inst.id, role: 'admin', updatedAt: new Date() })
      .where(eq(profiles.id, s.id));

    await db
      .insert(memberships)
      .values({
        profileId: s.id,
        institutionId: inst.id,
        role: 'admin',
        status: 'active',
      })
      .onConflictDoNothing();

    await logAudit(inst.id, s.id, 'institution.created', 'institution', inst.id, { name: inst.name });
    res.status(201).json({ institution: inst });
  } catch (err) {
    console.error('Institution create failed:', err);
    res.status(400).json({ error: 'Institution code may already be in use.' });
  }
});

// Members & Invitations (Admin)
apiRouter.get('/institution/members', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.json({ members: [], invitations: [], auditLogs: [] });
    return;
  }
  try {
    const memberRows = await db
      .select({
        id: profiles.id,
        email: profiles.email,
        fullName: profiles.fullName,
        role: profiles.role,
        department: profiles.department,
        studentCode: profiles.studentCode,
        createdAt: profiles.createdAt,
      })
      .from(profiles)
      .where(eq(profiles.institutionId, s.institutionId))
      .orderBy(asc(profiles.role), asc(profiles.fullName));

    const inviteRows = s.role === 'admin'
      ? await db
          .select()
          .from(invitations)
          .where(eq(invitations.institutionId, s.institutionId))
          .orderBy(desc(invitations.createdAt))
      : [];

    const logs = s.role === 'admin'
      ? await db
          .select({
            id: auditLogs.id,
            action: auditLogs.action,
            entityType: auditLogs.entityType,
            entityId: auditLogs.entityId,
            metadata: auditLogs.metadata,
            createdAt: auditLogs.createdAt,
            actorName: profiles.fullName,
          })
          .from(auditLogs)
          .leftJoin(profiles, eq(auditLogs.actorProfileId, profiles.id))
          .where(eq(auditLogs.institutionId, s.institutionId))
          .orderBy(desc(auditLogs.createdAt))
          .limit(30)
      : [];

    res.json({ members: memberRows, invitations: inviteRows, auditLogs: logs });
  } catch (err) {
    console.error('GET /institution/members error:', err);
    res.status(500).json({ error: 'Failed to load institution members.' });
  }
});

apiRouter.post('/institution/invitations', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.status(400).json({ error: 'Create or join an institution first.' });
    return;
  }
  const schema = z.object({
    email: z.string().email(),
    role: z.enum(['examiner', 'admin']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid email and role.' });
    return;
  }

  try {
    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);
    const [invite] = await db
      .insert(invitations)
      .values({
        institutionId: s.institutionId,
        email: parsed.data.email.toLowerCase(),
        role: parsed.data.role,
        token,
        status: 'pending',
        createdBy: s.id,
        expiresAt,
      })
      .returning();

    await logAudit(s.institutionId, s.id, 'invitation.created', 'invitation', invite.id, {
      email: invite.email,
      role: invite.role,
    });
    res.status(201).json({ invitation: invite });
  } catch (err) {
    console.error('Invitation creation error:', err);
    res.status(500).json({ error: 'Failed to create invitation.' });
  }
});

apiRouter.post('/invitations/accept', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  if (s.isDemo) {
    res.status(403).json({ error: 'Invitations cannot be accepted in Demo Mode.' });
    return;
  }
  const schema = z.object({ token: z.string().min(8) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid invitation code.' });
    return;
  }

  try {
    const [invite] = await db
      .select()
      .from(invitations)
      .where(and(eq(invitations.token, parsed.data.token.trim()), eq(invitations.status, 'pending')))
      .limit(1);

    if (!invite || invite.expiresAt < new Date()) {
      res.status(404).json({ error: 'Invitation is invalid or expired.' });
      return;
    }

    await db
      .update(profiles)
      .set({ institutionId: invite.institutionId, role: invite.role, updatedAt: new Date() })
      .where(eq(profiles.id, s.id));

    await db
      .insert(memberships)
      .values({
        profileId: s.id,
        institutionId: invite.institutionId,
        role: invite.role,
        status: 'active',
        invitedBy: invite.createdBy,
      })
      .onConflictDoUpdate({
        target: [memberships.profileId, memberships.institutionId],
        set: { role: invite.role, status: 'active' },
      });

    await db
      .update(invitations)
      .set({ status: 'accepted' })
      .where(eq(invitations.id, invite.id));

    await logAudit(invite.institutionId, s.id, 'invitation.accepted', 'invitation', invite.id, { role: invite.role });
    res.json({ ok: true, role: invite.role });
  } catch (err) {
    console.error('Accept invitation error:', err);
    res.status(500).json({ error: 'Failed to accept invitation.' });
  }
});

// ===================== SUBJECTS & TOPICS =====================

apiRouter.get('/subjects', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.json({ subjects: [], topics: [] });
    return;
  }
  try {
    const subjRows = await db
      .select()
      .from(subjects)
      .where(eq(subjects.institutionId, s.institutionId))
      .orderBy(asc(subjects.name));
    const topicRows = await db
      .select()
      .from(topics)
      .where(eq(topics.institutionId, s.institutionId))
      .orderBy(asc(topics.name));
    res.json({ subjects: subjRows, topics: topicRows });
  } catch (err) {
    console.error('GET /subjects error:', err);
    res.status(500).json({ error: 'Failed to load subjects.' });
  }
});

apiRouter.post('/subjects', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.status(400).json({ error: 'Institution required.' });
    return;
  }
  const schema = z.object({
    name: z.string().min(2).max(100),
    code: z.string().min(2).max(20),
    description: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid subject name and code.' });
    return;
  }
  try {
    const [created] = await db
      .insert(subjects)
      .values({
        institutionId: s.institutionId,
        name: parsed.data.name.trim(),
        code: parsed.data.code.toUpperCase().trim(),
        description: parsed.data.description?.trim() || '',
        isDemo: s.isDemo,
      })
      .returning();
    res.status(201).json({ subject: created });
  } catch {
    res.status(500).json({ error: 'Failed to create subject.' });
  }
});

apiRouter.post('/topics', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.status(400).json({ error: 'Institution required.' });
    return;
  }
  const schema = z.object({
    subjectId: z.number().int().positive(),
    name: z.string().min(2).max(100),
    description: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid subject and topic name.' });
    return;
  }
  try {
    const [created] = await db
      .insert(topics)
      .values({
        institutionId: s.institutionId,
        subjectId: parsed.data.subjectId,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || '',
      })
      .returning();
    res.status(201).json({ topic: created });
  } catch {
    res.status(500).json({ error: 'Failed to create topic.' });
  }
});

// ===================== QUESTION BANK (ADMIN / EXAMINER ONLY) =====================

apiRouter.get('/questions', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.json({ questions: [] });
    return;
  }

  try {
    const qRows = await db
      .select()
      .from(questions)
      .where(eq(questions.institutionId, s.institutionId))
      .orderBy(desc(questions.updatedAt), desc(questions.id));

    const qIds = qRows.map((q) => q.id);
    const subjRows = await db.select().from(subjects).where(eq(subjects.institutionId, s.institutionId));
    const topicRows = await db.select().from(topics).where(eq(topics.institutionId, s.institutionId));
    const subjMap = new Map(subjRows.map((r) => [r.id, r.name]));
    const topicMap = new Map(topicRows.map((r) => [r.id, r.name]));

    const optRows = qIds.length
      ? await db
          .select()
          .from(questionOptions)
          .where(inArray(questionOptions.questionId, qIds))
          .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id))
      : [];
    const keyRows = qIds.length
      ? await db
          .select()
          .from(privateAnswerKeys)
          .where(inArray(privateAnswerKeys.questionId, qIds))
      : [];

    const optsByQ = new Map<number, typeof optRows>();
    for (const o of optRows) {
      const list = optsByQ.get(o.questionId) || [];
      list.push(o);
      optsByQ.set(o.questionId, list);
    }
    const keyByQ = new Map(keyRows.map((k) => [k.questionId, k]));

    // Apply query filters safely
    const search = String(req.query.search || '').trim().toLowerCase();
    const subjectFilter = req.query.subjectId ? Number(req.query.subjectId) : null;
    const typeFilter = String(req.query.type || '');
    const difficultyFilter = String(req.query.difficulty || '');
    const statusFilter = String(req.query.status || '');

    const result = qRows
      .filter((q) => {
        if (subjectFilter && q.subjectId !== subjectFilter) return false;
        if (typeFilter && q.type !== typeFilter) return false;
        if (difficultyFilter && q.difficulty !== difficultyFilter) return false;
        if (statusFilter && q.status !== statusFilter) return false;
        if (search) {
          const hay = `${q.prompt} ${subjMap.get(q.subjectId) || ''} ${q.topicId ? topicMap.get(q.topicId) || '' : ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map((q) => ({
        ...q,
        marks: Number(q.marks),
        negativeMarks: Number(q.negativeMarks),
        subjectName: subjMap.get(q.subjectId) || 'General',
        topicName: q.topicId ? topicMap.get(q.topicId) || null : null,
        options: optsByQ.get(q.id) || [],
        answerKey: keyByQ.get(q.id) || null,
      }));

    res.json({ questions: result });
  } catch (err) {
    console.error('GET /questions error:', err);
    res.status(500).json({ error: 'Failed to load question bank.' });
  }
});

const questionPayloadSchema = z.object({
  subjectId: z.number().int().positive(),
  topicId: z.number().int().positive().nullable().optional(),
  type: z.enum(['single_mcq', 'multi_mcq', 'true_false', 'short_answer']),
  prompt: z.string().min(5).max(2000),
  codeSnippet: z.string().max(2000).nullable().optional(),
  imageUrl: z.string().max(500).nullable().optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  marks: z.number().min(0.5).max(100),
  negativeMarks: z.number().min(0).max(50).default(0),
  status: z.enum(['draft', 'published']).default('draft'),
  options: z.array(z.object({ content: z.string().min(1).max(600), isCorrect: z.boolean() })).optional(),
  correctBoolean: z.boolean().nullable().optional(),
  expectedShortAnswer: z.string().max(2000).nullable().optional(),
  rubric: z.string().max(1000).nullable().optional(),
  explanation: z.string().max(2000).default(''),
});

apiRouter.post('/questions', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.status(400).json({ error: 'Institution required.' });
    return;
  }
  const parsed = questionPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid question fields. Check prompt, marks, and options.' });
    return;
  }
  const d = parsed.data;
  if ((d.type === 'single_mcq' || d.type === 'multi_mcq') && (!d.options || d.options.length < 2)) {
    res.status(400).json({ error: 'MCQ questions require at least 2 options.' });
    return;
  }
  if (d.type === 'single_mcq' && d.options?.filter((o) => o.isCorrect).length !== 1) {
    res.status(400).json({ error: 'Single-answer MCQ requires exactly 1 correct option.' });
    return;
  }
  if (d.type === 'multi_mcq' && (d.options?.filter((o) => o.isCorrect).length ?? 0) < 1) {
    res.status(400).json({ error: 'Multiple-answer MCQ requires at least 1 correct option.' });
    return;
  }

  try {
    const safeImageUrl = d.imageUrl && (d.imageUrl.startsWith('https://') || d.imageUrl.startsWith('/'))
      ? d.imageUrl
      : null;

    const [created] = await db
      .insert(questions)
      .values({
        institutionId: s.institutionId,
        subjectId: d.subjectId,
        topicId: d.topicId ?? null,
        createdBy: s.id,
        type: d.type,
        prompt: d.prompt.trim(),
        codeSnippet: d.codeSnippet?.trim() || null,
        imageUrl: safeImageUrl,
        difficulty: d.difficulty,
        marks: d.marks.toFixed(2),
        negativeMarks: d.negativeMarks.toFixed(2),
        status: d.status,
        isDemo: s.isDemo,
      })
      .returning();

    const correctOptionIds: number[] = [];
    const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
    if ((d.type === 'single_mcq' || d.type === 'multi_mcq') && d.options) {
      for (let i = 0; i < d.options.length; i++) {
        const [opt] = await db
          .insert(questionOptions)
          .values({
            questionId: created.id,
            label: labels[i] || String(i + 1),
            content: d.options[i].content.trim(),
            sortOrder: i,
          })
          .returning();
        if (d.options[i].isCorrect) correctOptionIds.push(opt.id);
      }
    }

    await db.insert(privateAnswerKeys).values({
      questionId: created.id,
      correctOptionIds,
      correctBoolean: d.type === 'true_false' ? (d.correctBoolean ?? true) : null,
      expectedShortAnswer: d.type === 'short_answer' ? (d.expectedShortAnswer ?? null) : null,
      rubric: d.type === 'short_answer' ? (d.rubric ?? null) : null,
      explanation: d.explanation.trim(),
    });

    await logAudit(s.institutionId, s.id, 'question.created', 'question', created.id, { type: created.type, status: created.status });
    res.status(201).json({ id: created.id });
  } catch (err) {
    console.error('POST /questions error:', err);
    res.status(500).json({ error: 'Failed to save question.' });
  }
});

apiRouter.patch('/questions/:id', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  const qId = Number(req.params.id);
  if (!Number.isInteger(qId)) {
    res.status(400).json({ error: 'Invalid question ID.' });
    return;
  }

  const [existing] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.id, qId), eq(questions.institutionId, s.institutionId!)))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: 'Question not found.' });
    return;
  }

  const parsed = questionPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid question fields.' });
    return;
  }
  const d = parsed.data;

  try {
    await db
      .update(questions)
      .set({
        subjectId: d.subjectId,
        topicId: d.topicId ?? null,
        type: d.type,
        prompt: d.prompt.trim(),
        codeSnippet: d.codeSnippet?.trim() || null,
        difficulty: d.difficulty,
        marks: d.marks.toFixed(2),
        negativeMarks: d.negativeMarks.toFixed(2),
        status: d.status,
        updatedAt: new Date(),
      })
      .where(eq(questions.id, qId));

    const correctOptionIds: number[] = [];
    if ((d.type === 'single_mcq' || d.type === 'multi_mcq') && d.options) {
      await db.delete(questionOptions).where(eq(questionOptions.questionId, qId));
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      for (let i = 0; i < d.options.length; i++) {
        const [opt] = await db
          .insert(questionOptions)
          .values({
            questionId: qId,
            label: labels[i] || String(i + 1),
            content: d.options[i].content.trim(),
            sortOrder: i,
          })
          .returning();
        if (d.options[i].isCorrect) correctOptionIds.push(opt.id);
      }
    }

    await db
      .update(privateAnswerKeys)
      .set({
        correctOptionIds,
        correctBoolean: d.type === 'true_false' ? (d.correctBoolean ?? true) : null,
        expectedShortAnswer: d.type === 'short_answer' ? (d.expectedShortAnswer ?? null) : null,
        rubric: d.type === 'short_answer' ? (d.rubric ?? null) : null,
        explanation: d.explanation.trim(),
        updatedAt: new Date(),
      })
      .where(eq(privateAnswerKeys.questionId, qId));

    res.json({ ok: true });
  } catch (err) {
    console.error('PATCH /questions/:id error:', err);
    res.status(500).json({ error: 'Failed to update question.' });
  }
});

apiRouter.delete('/questions/:id', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  const qId = Number(req.params.id);
  if (!Number.isInteger(qId)) {
    res.status(400).json({ error: 'Invalid question ID.' });
    return;
  }
  try {
    await db
      .delete(questions)
      .where(and(eq(questions.id, qId), eq(questions.institutionId, s.institutionId!)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete question.' });
  }
});

// ===================== EXAMS (AUTHORING & CANDIDATE DISCOVERY) =====================

apiRouter.get('/exams', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  try {
    let examRows = s.institutionId
      ? await db
          .select()
          .from(exams)
          .where(eq(exams.institutionId, s.institutionId))
          .orderBy(desc(exams.createdAt))
      : await db
          .select()
          .from(exams)
          .where(and(eq(exams.visibility, 'public'), eq(exams.status, 'published'), eq(exams.isDemo, false)))
          .orderBy(desc(exams.createdAt));

    if (s.role === 'candidate') {
      const assignments = await db
        .select({ examId: candidateAssignments.examId })
        .from(candidateAssignments)
        .where(eq(candidateAssignments.candidateProfileId, s.id));
      const assignedIds = new Set(assignments.map((a) => a.examId));
      examRows = examRows.filter(
        (e) => e.status === 'published' && (e.visibility === 'public' || assignedIds.has(e.id)),
      );
    }

    const examIds = examRows.map((e) => e.id);
    const qCounts = examIds.length
      ? await db
          .select({ examId: examQuestions.examId, count: sql<number>`count(*)::int` })
          .from(examQuestions)
          .where(inArray(examQuestions.examId, examIds))
          .groupBy(examQuestions.examId)
      : [];
    const qCountMap = new Map(qCounts.map((r) => [r.examId, Number(r.count)]));

    const attemptCounts = examIds.length
      ? await db
          .select({ examId: attempts.examId, count: sql<number>`count(*)::int` })
          .from(attempts)
          .where(inArray(attempts.examId, examIds))
          .groupBy(attempts.examId)
      : [];
    const attemptCountMap = new Map(attemptCounts.map((r) => [r.examId, Number(r.count)]));

    const myAttempts =
      s.role === 'candidate' && examIds.length
        ? await db
            .select()
            .from(attempts)
            .where(and(eq(attempts.candidateProfileId, s.id), inArray(attempts.examId, examIds)))
            .orderBy(desc(attempts.attemptNumber))
        : [];

    const myResults =
      s.role === 'candidate' && myAttempts.length
        ? await db
            .select()
            .from(results)
            .where(inArray(results.attemptId, myAttempts.map((a) => a.id)))
        : [];
    const myResByAttempt = new Map(myResults.map((r) => [r.attemptId, r]));

    const subjRows = await db.select().from(subjects);
    const subjMap = new Map(subjRows.map((r) => [r.id, r.name]));

    const payload = examRows.map((e) => {
      const userAttempts = myAttempts.filter((a) => a.examId === e.id);
      const activeAttempt = userAttempts.find(
        (a) => a.status === 'in_progress' && !isAttemptExpired(new Date(a.deadlineAt)),
      );
      const latestCompleted = userAttempts.find((a) => a.status !== 'in_progress');
      const latestRes = latestCompleted ? myResByAttempt.get(latestCompleted.id) : null;

      return {
        id: e.id,
        title: e.title,
        description: e.description,
        instructions: e.instructions,
        subjectId: e.subjectId,
        subjectName: e.subjectId ? subjMap.get(e.subjectId) || 'General' : 'Multi-Subject',
        durationMinutes: e.durationMinutes,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        totalMarks: Number(e.totalMarks),
        passingMarks: Number(e.passingMarks),
        negativeMarkingEnabled: e.negativeMarkingEnabled,
        negativeMarkingPerWrong: Number(e.negativeMarkingPerWrong),
        randomizeQuestions: e.randomizeQuestions,
        randomizeOptions: e.randomizeOptions,
        maxAttempts: e.maxAttempts,
        visibility: e.visibility,
        resultPolicy: e.resultPolicy,
        revealAnswers: e.revealAnswers,
        revealExplanations: e.revealExplanations,
        status: e.status,
        currentVersionNumber: e.currentVersionNumber,
        questionCount: qCountMap.get(e.id) || 0,
        attemptCount: attemptCountMap.get(e.id) || 0,
        isLockedByAttempts: (attemptCountMap.get(e.id) || 0) > 0,
        myAttemptsUsed: userAttempts.length,
        activeAttemptId: activeAttempt?.id ?? null,
        latestCompletedAttemptId: latestCompleted?.id ?? null,
        latestResultPublished: Boolean(latestRes?.isPublished),
        latestPercentage: latestRes?.isPublished ? Number(latestRes.percentage) : null,
      };
    });

    res.json({ exams: payload });
  } catch (err) {
    console.error('GET /exams error:', err);
    res.status(500).json({ error: 'Failed to load exams.' });
  }
});

const examCreateSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().max(1000).default(''),
  instructions: z.string().max(2000).default(''),
  subjectId: z.number().int().positive().nullable().optional(),
  durationMinutes: z.number().int().min(5).max(300),
  startsAt: z.string(),
  endsAt: z.string(),
  passingMarks: z.number().min(0),
  negativeMarkingEnabled: z.boolean().default(false),
  negativeMarkingPerWrong: z.number().min(0).max(20).default(0.25),
  randomizeQuestions: z.boolean().default(false),
  randomizeOptions: z.boolean().default(false),
  maxAttempts: z.number().int().min(1).max(10).default(1),
  visibility: z.enum(['assigned', 'public']).default('assigned'),
  resultPolicy: z.enum(['immediate', 'scheduled', 'manual']).default('manual'),
  revealAnswers: z.boolean().default(true),
  revealExplanations: z.boolean().default(true),
  questionIds: z.array(z.number().int().positive()).min(1),
  assignedCandidateIds: z.array(z.number().int().positive()).default([]),
  publish: z.boolean().default(false),
});

apiRouter.post('/exams', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.status(400).json({ error: 'Institution required.' });
    return;
  }
  const parsed = examCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid exam details. Check title, dates, and selected questions.' });
    return;
  }
  const d = parsed.data;
  const startsAt = new Date(d.startsAt);
  const endsAt = new Date(d.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    res.status(400).json({ error: 'End date must be after start date.' });
    return;
  }

  try {
    // Verify questions belong to institution
    const validQs = await db
      .select({ id: questions.id, marks: questions.marks })
      .from(questions)
      .where(and(eq(questions.institutionId, s.institutionId), inArray(questions.id, d.questionIds)));

    if (validQs.length === 0) {
      res.status(400).json({ error: 'Select valid questions from your institution bank.' });
      return;
    }

    const totalMarks = validQs.reduce((acc, q) => acc + Number(q.marks), 0);

    const [created] = await db
      .insert(exams)
      .values({
        institutionId: s.institutionId,
        subjectId: d.subjectId ?? null,
        createdBy: s.id,
        title: d.title.trim(),
        description: d.description.trim(),
        instructions: d.instructions.trim() || 'Answer all questions carefully before the server deadline expires.',
        durationMinutes: d.durationMinutes,
        startsAt,
        endsAt,
        totalMarks: totalMarks.toFixed(2),
        passingMarks: Math.min(d.passingMarks, totalMarks).toFixed(2),
        negativeMarkingEnabled: d.negativeMarkingEnabled,
        negativeMarkingPerWrong: d.negativeMarkingPerWrong.toFixed(2),
        randomizeQuestions: d.randomizeQuestions,
        randomizeOptions: d.randomizeOptions,
        maxAttempts: d.maxAttempts,
        visibility: d.visibility,
        resultPolicy: d.resultPolicy,
        revealAnswers: d.revealAnswers,
        revealExplanations: d.revealExplanations,
        status: d.publish ? 'published' : 'draft',
        publishedAt: d.publish ? new Date() : null,
        isDemo: s.isDemo,
      })
      .returning();

    for (let i = 0; i < d.questionIds.length; i++) {
      if (!validQs.some((q) => q.id === d.questionIds[i])) continue;
      await db.insert(examQuestions).values({
        examId: created.id,
        questionId: d.questionIds[i],
        sortOrder: i,
      }).onConflictDoNothing();
    }

    for (const cId of d.assignedCandidateIds) {
      await db.insert(candidateAssignments).values({
        examId: created.id,
        candidateProfileId: cId,
        assignedBy: s.id,
      }).onConflictDoNothing();

      if (d.publish) {
        await db.insert(notifications).values({
          profileId: cId,
          institutionId: s.institutionId,
          title: `New exam assigned: ${created.title}`,
          message: `You have been assigned to take "${created.title}" (${created.durationMinutes} min).`,
          type: 'exam_assigned',
        });
      }
    }

    if (d.publish) {
      await buildAndSaveExamVersion(created.id, s.id, 1);
    }

    await logAudit(s.institutionId, s.id, d.publish ? 'exam.published' : 'exam.draft_created', 'exam', created.id, {
      title: created.title,
      questionCount: validQs.length,
    });

    res.status(201).json({ exam: created });
  } catch (err) {
    console.error('POST /exams error:', err);
    res.status(500).json({ error: 'Failed to create exam.' });
  }
});

apiRouter.post('/exams/:id/publish', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  const examId = Number(req.params.id);
  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }

  try {
    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.institutionId, s.institutionId!)))
      .limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }

    await buildAndSaveExamVersion(exam.id, s.id, exam.currentVersionNumber);
    const [updated] = await db
      .update(exams)
      .set({ status: 'published', publishedAt: new Date(), updatedAt: new Date() })
      .where(eq(exams.id, exam.id))
      .returning();

    await logAudit(s.institutionId, s.id, 'exam.published', 'exam', exam.id, { version: exam.currentVersionNumber });
    res.json({ exam: updated });
  } catch (err) {
    console.error('Publish exam error:', err);
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to publish exam.' });
  }
});

apiRouter.post('/exams/:id/close', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  const examId = Number(req.params.id);
  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  try {
    const [updated] = await db
      .update(exams)
      .set({ status: 'closed', updatedAt: new Date() })
      .where(and(eq(exams.id, examId), eq(exams.institutionId, s.institutionId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }
    res.json({ exam: updated });
  } catch {
    res.status(500).json({ error: 'Failed to close exam.' });
  }
});

// Candidate-safe exam metadata (never exposes questions or answer keys before attempt starts)
apiRouter.get('/exams/:id', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  const examId = Number(req.params.id);
  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  try {
    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }

    if (exam.institutionId !== s.institutionId && !(exam.visibility === 'public' && !exam.isDemo)) {
      res.status(403).json({ error: 'Access denied to this exam.' });
      return;
    }

    const qCountRow = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(examQuestions)
      .where(eq(examQuestions.examId, exam.id));

    const userAttempts = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.examId, exam.id), eq(attempts.candidateProfileId, s.id)))
      .orderBy(desc(attempts.attemptNumber));

    res.json({
      exam: {
        id: exam.id,
        title: exam.title,
        description: exam.description,
        instructions: exam.instructions,
        durationMinutes: exam.durationMinutes,
        startsAt: exam.startsAt,
        endsAt: exam.endsAt,
        totalMarks: Number(exam.totalMarks),
        passingMarks: Number(exam.passingMarks),
        negativeMarkingEnabled: exam.negativeMarkingEnabled,
        negativeMarkingPerWrong: Number(exam.negativeMarkingPerWrong),
        maxAttempts: exam.maxAttempts,
        resultPolicy: exam.resultPolicy,
        status: exam.status,
        questionCount: Number(qCountRow[0]?.count || 0),
        myAttempts: userAttempts,
      },
    });
  } catch (err) {
    console.error('GET /exams/:id error:', err);
    res.status(500).json({ error: 'Failed to load exam details.' });
  }
});

// ===================== CANDIDATE ATTEMPTS & AUTOSAVE =====================

apiRouter.post('/attempts/start', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  const schema = z.object({ examId: z.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid examId.' });
    return;
  }

  try {
    const [exam] = await db
      .select()
      .from(exams)
      .where(eq(exams.id, parsed.data.examId))
      .limit(1);

    if (!exam || exam.status !== 'published') {
      res.status(404).json({ error: 'This exam is not currently published.' });
      return;
    }

    if (s.isDemo && !exam.isDemo) {
      res.status(403).json({ error: 'Demo sessions can only access isolated practice exams.' });
      return;
    }

    if (exam.visibility === 'assigned' && s.role === 'candidate') {
      const [assignment] = await db
        .select()
        .from(candidateAssignments)
        .where(and(eq(candidateAssignments.examId, exam.id), eq(candidateAssignments.candidateProfileId, s.id)))
        .limit(1);
      if (!assignment) {
        res.status(403).json({ error: 'You are not assigned to this exam.' });
        return;
      }
    }

    const now = new Date();
    if (now < new Date(exam.startsAt)) {
      res.status(400).json({ error: 'This exam has not opened yet.' });
      return;
    }
    if (now > new Date(exam.endsAt)) {
      res.status(400).json({ error: 'The exam scheduling window has closed.' });
      return;
    }

    // Resume any active in-progress attempt without resetting timer
    const existingAttempts = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.examId, exam.id), eq(attempts.candidateProfileId, s.id)))
      .orderBy(desc(attempts.attemptNumber));

    for (const att of existingAttempts) {
      if (att.status === 'in_progress') {
        if (isAttemptExpired(new Date(att.deadlineAt), now)) {
          await finalizeAttempt(att.id, 'expired');
        } else {
          res.json({ attemptId: att.id, resumed: true });
          return;
        }
      }
    }

    if (existingAttempts.length >= exam.maxAttempts) {
      res.status(400).json({ error: `Attempt limit reached (${exam.maxAttempts} allowed).` });
      return;
    }

    // Ensure immutable exam version snapshot exists
    let [version] = await db
      .select()
      .from(examVersions)
      .where(and(eq(examVersions.examId, exam.id), eq(examVersions.versionNumber, exam.currentVersionNumber)))
      .limit(1);

    if (!version) {
      const built = await buildAndSaveExamVersion(exam.id, exam.createdBy, exam.currentVersionNumber);
      version = built.version;
    }

    const qIds = version.snapshotJson.questions.map((q) => q.id);
    const orderedQIds = version.snapshotJson.randomizeQuestions ? shuffleArray(qIds) : qIds;
    const optionOrder: Record<string, number[]> = {};
    for (const q of version.snapshotJson.questions) {
      if (q.options.length > 0) {
        const optIds = q.options.map((o) => o.id);
        optionOrder[String(q.id)] = version.snapshotJson.randomizeOptions ? shuffleArray(optIds) : optIds;
      }
    }

    const deadlineByDuration = new Date(now.getTime() + version.snapshotJson.durationMinutes * 60 * 1000);
    const deadlineAt = deadlineByDuration < new Date(exam.endsAt) ? deadlineByDuration : new Date(exam.endsAt);

    const [created] = await db
      .insert(attempts)
      .values({
        examId: exam.id,
        examVersionId: version.id,
        candidateProfileId: s.id,
        attemptNumber: existingAttempts.length + 1,
        status: 'in_progress',
        startedAt: now,
        deadlineAt,
        questionOrderJson: orderedQIds,
        optionOrderJson: optionOrder,
        isDemo: s.isDemo,
      })
      .returning();

    await logAudit(exam.institutionId, s.id, 'attempt.started', 'attempt', created.id, {
      examId: exam.id,
      attemptNumber: created.attemptNumber,
    });

    res.status(201).json({ attemptId: created.id, resumed: false });
  } catch (err) {
    console.error('POST /attempts/start error:', err);
    res.status(500).json({ error: 'Unable to start exam attempt.' });
  }
});

// Returns attempt snapshot STRICTLY WITHOUT privateAnswerKeys
apiRouter.get('/attempts/:id', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  const attemptId = Number(req.params.id);
  if (!Number.isInteger(attemptId)) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }

  try {
    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
    if (!attempt) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }

    if (attempt.candidateProfileId !== s.id && s.role === 'candidate') {
      res.status(403).json({ error: 'You cannot access another candidate’s attempt.' });
      return;
    }

    const now = new Date();
    if (attempt.status === 'in_progress' && isAttemptExpired(new Date(attempt.deadlineAt), now)) {
      await finalizeAttempt(attempt.id, 'expired');
    }

    const [freshAttempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
    const [version] = await db
      .select({ id: examVersions.id, versionNumber: examVersions.versionNumber, snapshotJson: examVersions.snapshotJson })
      .from(examVersions)
      .where(eq(examVersions.id, attempt.examVersionId))
      .limit(1);

    if (!version) {
      res.status(404).json({ error: 'Exam snapshot unavailable.' });
      return;
    }

    const savedAnswers = await db
      .select()
      .from(attemptAnswers)
      .where(eq(attemptAnswers.attemptId, attemptId));

    const snap = version.snapshotJson;
    const qMap = new Map(snap.questions.map((q) => [q.id, q]));
    const orderedQuestions = (freshAttempt.questionOrderJson.length
      ? freshAttempt.questionOrderJson
      : snap.questions.map((q) => q.id)
    )
      .map((qId) => qMap.get(qId))
      .filter((q): q is NonNullable<typeof q> => Boolean(q))
      .map((q) => {
        const ord = freshAttempt.optionOrderJson?.[String(q.id)];
        const optMap = new Map(q.options.map((o) => [o.id, o]));
        const orderedOpts = ord?.length
          ? ord.map((oid) => optMap.get(oid)).filter((o): o is NonNullable<typeof o> => Boolean(o))
          : q.options;
        // Explicitly omit any answer key fields — only safe candidate fields leave the server!
        return {
          id: q.id,
          subjectName: q.subjectName,
          topicName: q.topicName,
          type: q.type,
          prompt: q.prompt,
          codeSnippet: q.codeSnippet,
          imageUrl: q.imageUrl,
          difficulty: q.difficulty,
          marks: q.marks,
          negativeMarks: q.negativeMarks,
          options: orderedOpts.map((o, idx) => ({
            id: o.id,
            label: ['A', 'B', 'C', 'D', 'E', 'F'][idx] || o.label,
            content: o.content,
          })),
        };
      });

    res.json({
      attempt: {
        id: freshAttempt.id,
        examId: freshAttempt.examId,
        attemptNumber: freshAttempt.attemptNumber,
        status: freshAttempt.status,
        startedAt: freshAttempt.startedAt,
        deadlineAt: freshAttempt.deadlineAt,
        submittedAt: freshAttempt.submittedAt,
        serverNow: now.toISOString(),
      },
      exam: {
        title: snap.title,
        description: snap.description,
        instructions: snap.instructions,
        durationMinutes: snap.durationMinutes,
        totalMarks: snap.totalMarks,
        passingMarks: snap.passingMarks,
        negativeMarkingEnabled: snap.negativeMarkingEnabled,
        negativeMarkingPerWrong: snap.negativeMarkingPerWrong,
      },
      questions: orderedQuestions,
      answers: savedAnswers,
    });
  } catch (err) {
    console.error('GET /attempts/:id error:', err);
    res.status(500).json({ error: 'Failed to load exam session.' });
  }
});

const saveAnswerSchema = z.object({
  questionId: z.number().int().positive(),
  selectedOptionIds: z.array(z.number().int().positive()).default([]),
  booleanAnswer: z.boolean().nullable().optional(),
  textAnswer: z.string().max(4000).nullable().optional(),
  markedForReview: z.boolean().default(false),
});

apiRouter.put('/attempts/:id/answers', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  const attemptId = Number(req.params.id);
  if (!Number.isInteger(attemptId)) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }

  const parsed = saveAnswerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid answer payload.' });
    return;
  }

  try {
    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
    if (!attempt || attempt.candidateProfileId !== s.id) {
      res.status(403).json({ error: 'Unauthorized attempt access.' });
      return;
    }

    if (attempt.status !== 'in_progress') {
      res.status(409).json({ error: 'This attempt has already been finalized.' });
      return;
    }

    const now = new Date();
    if (isAttemptExpired(new Date(attempt.deadlineAt), now)) {
      await finalizeAttempt(attempt.id, 'expired');
      res.status(409).json({ error: 'Time expired. Late answer changes are rejected.', expired: true });
      return;
    }

    // Validate questionId and optionIds exist in the immutable snapshot
    const [version] = await db
      .select({ snapshotJson: examVersions.snapshotJson })
      .from(examVersions)
      .where(eq(examVersions.id, attempt.examVersionId))
      .limit(1);

    const qSnap = version?.snapshotJson.questions.find((q) => q.id === parsed.data.questionId);
    if (!qSnap) {
      res.status(400).json({ error: 'Question does not belong to this exam.' });
      return;
    }

    const validOptIds = new Set(qSnap.options.map((o) => o.id));
    const filteredSelected = parsed.data.selectedOptionIds.filter((oid) => validOptIds.has(oid));
    const normalizedSelected = qSnap.type === 'single_mcq' ? filteredSelected.slice(0, 1) : filteredSelected;

    const hasResponse =
      normalizedSelected.length > 0 ||
      parsed.data.booleanAnswer === true ||
      parsed.data.booleanAnswer === false ||
      Boolean(parsed.data.textAnswer && parsed.data.textAnswer.trim().length > 0);

    await db
      .insert(attemptAnswers)
      .values({
        attemptId,
        questionId: parsed.data.questionId,
        selectedOptionIds: normalizedSelected,
        booleanAnswer: qSnap.type === 'true_false' ? (parsed.data.booleanAnswer ?? null) : null,
        textAnswer: qSnap.type === 'short_answer' ? (parsed.data.textAnswer ?? null) : null,
        markedForReview: parsed.data.markedForReview,
        answeredAt: hasResponse ? now : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [attemptAnswers.attemptId, attemptAnswers.questionId],
        set: {
          selectedOptionIds: normalizedSelected,
          booleanAnswer: qSnap.type === 'true_false' ? (parsed.data.booleanAnswer ?? null) : null,
          textAnswer: qSnap.type === 'short_answer' ? (parsed.data.textAnswer ?? null) : null,
          markedForReview: parsed.data.markedForReview,
          answeredAt: hasResponse ? now : null,
          updatedAt: now,
        },
      });

    res.json({ saved: true, savedAt: now.toISOString(), serverNow: now.toISOString() });
  } catch (err) {
    console.error('PUT /attempts/:id/answers error:', err);
    res.status(500).json({ error: 'Failed to save answer.' });
  }
});

apiRouter.post('/attempts/:id/submit', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  const attemptId = Number(req.params.id);
  if (!Number.isInteger(attemptId)) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }

  try {
    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
    if (!attempt || attempt.candidateProfileId !== s.id) {
      res.status(403).json({ error: 'Unauthorized attempt access.' });
      return;
    }

    const expired = isAttemptExpired(new Date(attempt.deadlineAt));
    const outcome = await finalizeAttempt(attemptId, expired ? 'expired' : 'submitted');

    if (!outcome.alreadySubmitted) {
      const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1);
      await logAudit(exam?.institutionId ?? null, s.id, 'attempt.submitted', 'attempt', attemptId, {
        expired,
      });
    }

    res.json({
      submitted: true,
      alreadySubmitted: outcome.alreadySubmitted,
      status: outcome.attempt.status,
      isPublished: Boolean(outcome.result?.isPublished),
      attemptId,
    });
  } catch (err) {
    console.error('POST /attempts/:id/submit error:', err);
    res.status(500).json({ error: 'Failed to submit exam.' });
  }
});

// Candidate Result View (strictly respects publication policy & reveal settings)
apiRouter.get('/attempts/:id/result', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  const attemptId = Number(req.params.id);
  if (!Number.isInteger(attemptId)) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }

  try {
    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
    if (!attempt) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }

    const isStaff = s.role === 'admin' || s.role === 'examiner';
    if (!isStaff && attempt.candidateProfileId !== s.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const [resRow] = await db.select().from(results).where(eq(results.attemptId, attemptId)).limit(1);
    if (!resRow) {
      res.status(404).json({ error: 'Evaluation has not been completed yet.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1);
    if (isStaff && exam && exam.institutionId !== s.institutionId) {
      res.status(403).json({ error: 'Institution access denied.' });
      return;
    }

    if (!isStaff && !resRow.isPublished) {
      res.json({
        published: false,
        examTitle: exam?.title || 'Assessment',
        submittedAt: attempt.submittedAt,
        evaluationStatus: resRow.evaluationStatus,
        message: 'Your submission has been received. Results will appear here once published by your examiner.',
      });
      return;
    }

    const [version] = await db
      .select()
      .from(examVersions)
      .where(eq(examVersions.id, attempt.examVersionId))
      .limit(1);

    const savedAnswers = await db
      .select()
      .from(attemptAnswers)
      .where(eq(attemptAnswers.attemptId, attemptId));

    const reviews = await db
      .select()
      .from(manualReviews)
      .where(eq(manualReviews.attemptId, attemptId));

    const snap = version!.snapshotJson;
    const keys = version!.privateKeysJson;
    const summary = evaluateAttemptSnapshot(
      snap,
      keys,
      savedAnswers.map((a) => ({
        questionId: a.questionId,
        selectedOptionIds: a.selectedOptionIds || [],
        booleanAnswer: a.booleanAnswer ?? null,
        textAnswer: a.textAnswer ?? null,
      })),
      reviews.map((r) => ({ questionId: r.questionId, awardedMarks: Number(r.awardedMarks) })),
    );

    const canRevealAnswers = isStaff || snap.revealAnswers;
    const canRevealExplanations = isStaff || snap.revealExplanations;
    const keyMap = new Map(keys.map((k) => [k.questionId, k]));
    const ansMap = new Map(savedAnswers.map((a) => [a.questionId, a]));
    const revMap = new Map(reviews.map((r) => [r.questionId, r]));
    const detailMap = new Map(summary.details.map((d) => [d.questionId, d]));

    const breakdown = snap.questions.map((q) => {
      const ans = ansMap.get(q.id);
      const key = keyMap.get(q.id);
      const rev = revMap.get(q.id);
      const det = detailMap.get(q.id);
      return {
        questionId: q.id,
        subjectName: q.subjectName,
        topicName: q.topicName,
        type: q.type,
        difficulty: q.difficulty,
        prompt: q.prompt,
        codeSnippet: q.codeSnippet,
        options: q.options,
        selectedOptionIds: ans?.selectedOptionIds || [],
        booleanAnswer: ans?.booleanAnswer ?? null,
        textAnswer: ans?.textAnswer ?? null,
        outcome: det?.outcome || 'unanswered',
        marksAwarded: det?.marksAwarded ?? 0,
        maxMarks: q.marks,
        manualFeedback: rev?.feedback ?? null,
        correctOptionIds: canRevealAnswers ? key?.correctOptionIds || [] : undefined,
        correctBoolean: canRevealAnswers ? key?.correctBoolean ?? null : undefined,
        expectedShortAnswer: canRevealAnswers ? key?.expectedShortAnswer ?? null : undefined,
        explanation: canRevealExplanations ? key?.explanation || '' : undefined,
      };
    });

    res.json({
      published: true,
      examTitle: snap.title,
      submittedAt: attempt.submittedAt,
      passingMarks: snap.passingMarks,
      negativeMarkingEnabled: snap.negativeMarkingEnabled,
      result: {
        ...resRow,
        totalMarks: Number(resRow.totalMarks),
        obtainedMarks: Number(resRow.obtainedMarks),
        objectiveMarks: Number(resRow.objectiveMarks),
        manualMarks: Number(resRow.manualMarks),
        percentage: Number(resRow.percentage),
      },
      breakdown,
    });
  } catch (err) {
    console.error('GET /attempts/:id/result error:', err);
    res.status(500).json({ error: 'Failed to load result.' });
  }
});

// ===================== EXAMINER REVIEWS & RESULT PUBLICATION =====================

apiRouter.get('/results', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.json({ results: [] });
    return;
  }

  try {
    const rows = await db
      .select({
        resultId: results.id,
        attemptId: results.attemptId,
        examId: results.examId,
        examTitle: exams.title,
        candidateId: profiles.id,
        candidateName: profiles.fullName,
        candidateEmail: profiles.email,
        studentCode: profiles.studentCode,
        totalMarks: results.totalMarks,
        obtainedMarks: results.obtainedMarks,
        correctCount: results.correctCount,
        incorrectCount: results.incorrectCount,
        unansweredCount: results.unansweredCount,
        pendingReviewCount: results.pendingReviewCount,
        percentage: results.percentage,
        passed: results.passed,
        evaluationStatus: results.evaluationStatus,
        isPublished: results.isPublished,
        publishedAt: results.publishedAt,
        submittedAt: attempts.submittedAt,
        attemptStatus: attempts.status,
      })
      .from(results)
      .innerJoin(exams, eq(results.examId, exams.id))
      .innerJoin(attempts, eq(results.attemptId, attempts.id))
      .innerJoin(profiles, eq(results.candidateProfileId, profiles.id))
      .where(eq(exams.institutionId, s.institutionId))
      .orderBy(desc(attempts.submittedAt), desc(results.id));

    res.json({
      results: rows.map((r) => ({
        ...r,
        totalMarks: Number(r.totalMarks),
        obtainedMarks: Number(r.obtainedMarks),
        percentage: Number(r.percentage),
      })),
    });
  } catch (err) {
    console.error('GET /results error:', err);
    res.status(500).json({ error: 'Failed to load results.' });
  }
});

apiRouter.get('/reviews/pending', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.json({ pending: [] });
    return;
  }

  try {
    const pendingRows = await db
      .select({
        resultId: results.id,
        attemptId: attempts.id,
        examId: exams.id,
        examTitle: exams.title,
        examVersionId: attempts.examVersionId,
        candidateName: profiles.fullName,
        candidateEmail: profiles.email,
        submittedAt: attempts.submittedAt,
      })
      .from(results)
      .innerJoin(attempts, eq(results.attemptId, attempts.id))
      .innerJoin(exams, eq(results.examId, exams.id))
      .innerJoin(profiles, eq(results.candidateProfileId, profiles.id))
      .where(and(eq(exams.institutionId, s.institutionId), sql`${results.pendingReviewCount} > 0`));

    const items = [];
    for (const row of pendingRows) {
      const [ver] = await db
        .select()
        .from(examVersions)
        .where(eq(examVersions.id, row.examVersionId))
        .limit(1);
      if (!ver) continue;

      const answers = await db
        .select()
        .from(attemptAnswers)
        .where(eq(attemptAnswers.attemptId, row.attemptId));
      const existingRevs = await db
        .select()
        .from(manualReviews)
        .where(eq(manualReviews.attemptId, row.attemptId));

      const revQIds = new Set(existingRevs.map((r) => r.questionId));
      const ansMap = new Map(answers.map((a) => [a.questionId, a]));
      const keyMap = new Map(ver.privateKeysJson.map((k) => [k.questionId, k]));

      const shortQuestions = ver.snapshotJson.questions
        .filter((q) => q.type === 'short_answer' && !revQIds.has(q.id))
        .map((q) => ({
          questionId: q.id,
          prompt: q.prompt,
          maxMarks: q.marks,
          candidateAnswer: ansMap.get(q.id)?.textAnswer || '',
          expectedShortAnswer: keyMap.get(q.id)?.expectedShortAnswer || '',
          rubric: keyMap.get(q.id)?.rubric || '',
        }))
        .filter((q) => q.candidateAnswer.trim().length > 0);

      if (shortQuestions.length > 0) {
        items.push({ ...row, questions: shortQuestions });
      }
    }

    res.json({ pending: items });
  } catch (err) {
    console.error('GET /reviews/pending error:', err);
    res.status(500).json({ error: 'Failed to load pending manual reviews.' });
  }
});

apiRouter.post('/reviews/:attemptId', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  const attemptId = Number(req.params.attemptId);
  if (!Number.isInteger(attemptId)) {
    res.status(400).json({ error: 'Invalid attempt ID.' });
    return;
  }

  const schema = z.object({
    questionId: z.number().int().positive(),
    awardedMarks: z.number().min(0).max(100),
    feedback: z.string().max(1000).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review grade payload.' });
    return;
  }

  try {
    const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1);
    if (!attempt) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, attempt.examId)).limit(1);
    if (!exam || exam.institutionId !== s.institutionId) {
      res.status(403).json({ error: 'Institution access denied.' });
      return;
    }

    const [resRow] = await db.select().from(results).where(eq(results.attemptId, attemptId)).limit(1);
    const [ver] = await db.select().from(examVersions).where(eq(examVersions.id, attempt.examVersionId)).limit(1);
    if (!resRow || !ver) {
      res.status(404).json({ error: 'Result snapshot missing.' });
      return;
    }

    const qSnap = ver.snapshotJson.questions.find((q) => q.id === parsed.data.questionId);
    if (!qSnap) {
      res.status(400).json({ error: 'Question not in exam version.' });
      return;
    }

    const clamped = Math.min(qSnap.marks, Math.max(0, parsed.data.awardedMarks));

    await db
      .insert(manualReviews)
      .values({
        attemptId,
        resultId: resRow.id,
        questionId: qSnap.id,
        reviewerProfileId: s.id,
        awardedMarks: clamped.toFixed(2),
        maxMarks: qSnap.marks.toFixed(2),
        feedback: parsed.data.feedback.trim(),
        reviewedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [manualReviews.attemptId, manualReviews.questionId],
        set: {
          awardedMarks: clamped.toFixed(2),
          feedback: parsed.data.feedback.trim(),
          reviewerProfileId: s.id,
          reviewedAt: new Date(),
        },
      });

    // Re-evaluate full result safely on server
    const allAns = await db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, attemptId));
    const allRevs = await db.select().from(manualReviews).where(eq(manualReviews.attemptId, attemptId));
    const summary = evaluateAttemptSnapshot(
      ver.snapshotJson,
      ver.privateKeysJson,
      allAns.map((a) => ({
        questionId: a.questionId,
        selectedOptionIds: a.selectedOptionIds || [],
        booleanAnswer: a.booleanAnswer ?? null,
        textAnswer: a.textAnswer ?? null,
      })),
      allRevs.map((r) => ({ questionId: r.questionId, awardedMarks: Number(r.awardedMarks) })),
    );

    await db
      .update(results)
      .set({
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
        evaluatedAt: new Date(),
      })
      .where(eq(results.id, resRow.id));

    if (summary.pendingReviewCount === 0) {
      await db
        .update(attempts)
        .set({ status: 'evaluated' })
        .where(eq(attempts.id, attemptId));
    }

    await logAudit(s.institutionId, s.id, 'review.graded', 'attempt', attemptId, {
      questionId: qSnap.id,
      awardedMarks: clamped,
    });

    res.json({ ok: true, summary });
  } catch (err) {
    console.error('POST /reviews/:attemptId error:', err);
    res.status(500).json({ error: 'Failed to save manual review.' });
  }
});

apiRouter.post('/exams/:id/publish-results', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  const examId = Number(req.params.id);
  if (!Number.isInteger(examId)) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }

  try {
    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.institutionId, s.institutionId!)))
      .limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }

    const pending = await db
      .select()
      .from(results)
      .where(and(eq(results.examId, exam.id), sql`${results.pendingReviewCount} > 0`));
    if (pending.length > 0) {
      res.status(400).json({ error: `Complete ${pending.length} pending manual review(s) before publishing results.` });
      return;
    }

    const unpublished = await db
      .update(results)
      .set({ isPublished: true, publishedAt: new Date(), publishedBy: s.id })
      .where(and(eq(results.examId, exam.id), eq(results.isPublished, false)))
      .returning();

    for (const r of unpublished) {
      await db.insert(notifications).values({
        profileId: r.candidateProfileId,
        institutionId: s.institutionId,
        title: `Results published: ${exam.title}`,
        message: `Your evaluation for "${exam.title}" is now available to view.`,
        type: 'results_published',
      });
    }

    await logAudit(s.institutionId, s.id, 'results.published', 'exam', exam.id, {
      publishedCount: unpublished.length,
    });

    res.json({ publishedCount: unpublished.length });
  } catch (err) {
    console.error('Publish results error:', err);
    res.status(500).json({ error: 'Failed to publish results.' });
  }
});

// Candidate's own past attempts & published results
apiRouter.get('/my-results', requireAuth, async (req: AuthRequest, res) => {
  const s = req.session!;
  try {
    const rows = await db
      .select({
        attemptId: attempts.id,
        examId: attempts.examId,
        examTitle: exams.title,
        attemptNumber: attempts.attemptNumber,
        attemptStatus: attempts.status,
        startedAt: attempts.startedAt,
        submittedAt: attempts.submittedAt,
        resultId: results.id,
        totalMarks: results.totalMarks,
        obtainedMarks: results.obtainedMarks,
        percentage: results.percentage,
        passed: results.passed,
        isPublished: results.isPublished,
        evaluationStatus: results.evaluationStatus,
      })
      .from(attempts)
      .innerJoin(exams, eq(attempts.examId, exams.id))
      .leftJoin(results, eq(results.attemptId, attempts.id))
      .where(eq(attempts.candidateProfileId, s.id))
      .orderBy(desc(attempts.startedAt));

    res.json({
      attempts: rows.map((r) => ({
        ...r,
        totalMarks: r.isPublished && r.totalMarks ? Number(r.totalMarks) : null,
        obtainedMarks: r.isPublished && r.obtainedMarks ? Number(r.obtainedMarks) : null,
        percentage: r.isPublished && r.percentage ? Number(r.percentage) : null,
      })),
    });
  } catch (err) {
    console.error('GET /my-results error:', err);
    res.status(500).json({ error: 'Failed to load attempts.' });
  }
});

// ===================== REPORTING & ANALYTICS =====================

apiRouter.get('/analytics/overview', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.json({
      kpis: { totalQuestions: 0, publishedExams: 0, totalAttempts: 0, avgScore: 0, passRate: 0, pendingReviews: 0, completionRate: 0 },
      topicStats: [],
      difficultyStats: [],
      examSummary: [],
    });
    return;
  }

  try {
    const qRows = await db.select().from(questions).where(eq(questions.institutionId, s.institutionId));
    const examRows = await db.select().from(exams).where(eq(exams.institutionId, s.institutionId));
    const examIds = examRows.map((e) => e.id);
    const subjRows = await db.select().from(subjects).where(eq(subjects.institutionId, s.institutionId));
    const topicRows = await db.select().from(topics).where(eq(topics.institutionId, s.institutionId));
    const subjMap = new Map(subjRows.map((r) => [r.id, r.name]));
    const topicMap = new Map(topicRows.map((r) => [r.id, r.name]));

    const resRows = examIds.length
      ? await db.select().from(results).where(inArray(results.examId, examIds))
      : [];
    const attemptRows = examIds.length
      ? await db.select().from(attempts).where(inArray(attempts.examId, examIds))
      : [];
    const assignmentRows = examIds.length
      ? await db.select().from(candidateAssignments).where(inArray(candidateAssignments.examId, examIds))
      : [];

    const avgScore = resRows.length
      ? Math.round((resRows.reduce((a, r) => a + Number(r.percentage), 0) / resRows.length) * 10) / 10
      : 0;
    const completedRes = resRows.filter((r) => r.pendingReviewCount === 0);
    const passRate = completedRes.length
      ? Math.round((completedRes.filter((r) => r.passed).length / completedRes.length) * 1000) / 10
      : 0;
    const pendingReviews = resRows.reduce((a, r) => a + r.pendingReviewCount, 0);
    const completionRate = assignmentRows.length
      ? Math.min(100, Math.round((resRows.length / assignmentRows.length) * 1000) / 10)
      : attemptRows.length
        ? Math.round((resRows.length / attemptRows.length) * 1000) / 10
        : 0;

    // Topic-wise accuracy from attempts & exam versions
    const versionIds = Array.from(new Set(attemptRows.map((a) => a.examVersionId)));
    const verRows = versionIds.length
      ? await db.select().from(examVersions).where(inArray(examVersions.id, versionIds))
      : [];
    const verMap = new Map(verRows.map((v) => [v.id, v]));

    const attemptIds = resRows.map((r) => r.attemptId);
    const allAns = attemptIds.length
      ? await db.select().from(attemptAnswers).where(inArray(attemptAnswers.attemptId, attemptIds))
      : [];
    const allRevs = attemptIds.length
      ? await db.select().from(manualReviews).where(inArray(manualReviews.attemptId, attemptIds))
      : [];

    const ansByAtt = new Map<number, typeof allAns>();
    for (const a of allAns) {
      const arr = ansByAtt.get(a.attemptId) || [];
      arr.push(a);
      ansByAtt.set(a.attemptId, arr);
    }
    const revByAtt = new Map<number, typeof allRevs>();
    for (const r of allRevs) {
      const arr = revByAtt.get(r.attemptId) || [];
      arr.push(r);
      revByAtt.set(r.attemptId, arr);
    }

    const topicAgg = new Map<string, { name: string; subject: string; correct: number; total: number }>();
    const diffAgg = new Map<string, { difficulty: string; correct: number; total: number }>();

    for (const resItem of resRows) {
      const att = attemptRows.find((a) => a.id === resItem.attemptId);
      if (!att) continue;
      const ver = verMap.get(att.examVersionId);
      if (!ver) continue;

      const evalRes = evaluateAttemptSnapshot(
        ver.snapshotJson,
        ver.privateKeysJson,
        (ansByAtt.get(att.id) || []).map((a) => ({
          questionId: a.questionId,
          selectedOptionIds: a.selectedOptionIds || [],
          booleanAnswer: a.booleanAnswer ?? null,
          textAnswer: a.textAnswer ?? null,
        })),
        (revByAtt.get(att.id) || []).map((r) => ({ questionId: r.questionId, awardedMarks: Number(r.awardedMarks) })),
      );

      for (const det of evalRes.details) {
        if (det.outcome === 'pending_review') continue;
        const qSnap = ver.snapshotJson.questions.find((q) => q.id === det.questionId);
        if (!qSnap) continue;
        const tName = qSnap.topicName || 'General';
        const curT = topicAgg.get(tName) || { name: tName, subject: qSnap.subjectName, correct: 0, total: 0 };
        curT.total += 1;
        if (det.outcome === 'correct' || (det.outcome === 'manually_graded' && det.marksAwarded >= det.maxMarks * 0.5)) {
          curT.correct += 1;
        }
        topicAgg.set(tName, curT);

        const dKey = qSnap.difficulty;
        const curD = diffAgg.get(dKey) || { difficulty: dKey, correct: 0, total: 0 };
        curD.total += 1;
        if (det.outcome === 'correct' || (det.outcome === 'manually_graded' && det.marksAwarded >= det.maxMarks * 0.5)) {
          curD.correct += 1;
        }
        diffAgg.set(dKey, curD);
      }
    }

    // Fallback question inventory by subject if no attempts yet
    const subjectInventory = subjRows.map((sub) => ({
      name: sub.name,
      count: qRows.filter((q) => q.subjectId === sub.id).length,
      topics: topicRows.filter((t) => t.subjectId === sub.id).length,
    }));

    const examSummary = examRows.map((e) => {
      const eRes = resRows.filter((r) => r.examId === e.id);
      const eAvg = eRes.length
        ? Math.round((eRes.reduce((a, r) => a + Number(r.percentage), 0) / eRes.length) * 10) / 10
        : 0;
      const eCompleted = eRes.filter((r) => r.pendingReviewCount === 0);
      const ePass = eCompleted.length
        ? Math.round((eCompleted.filter((r) => r.passed).length / eCompleted.length) * 100)
        : 0;
      return {
        id: e.id,
        title: e.title,
        status: e.status,
        subjectName: e.subjectId ? subjMap.get(e.subjectId) || 'General' : 'Multi-Subject',
        attempts: eRes.length,
        avgPercentage: eAvg,
        passRate: ePass,
        pendingReviews: eRes.reduce((a, r) => a + r.pendingReviewCount, 0),
        unpublishedCount: eRes.filter((r) => !r.isPublished).length,
      };
    });

    res.json({
      kpis: {
        totalQuestions: qRows.length,
        publishedExams: examRows.filter((e) => e.status === 'published').length,
        totalAttempts: resRows.length,
        avgScore,
        passRate,
        pendingReviews,
        completionRate,
      },
      topicStats: Array.from(topicAgg.values())
        .map((t) => ({ ...t, accuracy: t.total ? Math.round((t.correct / t.total) * 100) : 0 }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 10),
      difficultyStats: ['easy', 'medium', 'hard'].map((d) => {
        const entry = diffAgg.get(d);
        return {
          difficulty: d.charAt(0).toUpperCase() + d.slice(1),
          accuracy: entry?.total ? Math.round((entry.correct / entry.total) * 100) : 0,
          responses: entry?.total || 0,
          questionCount: qRows.filter((q) => q.difficulty === d).length,
        };
      }),
      subjectInventory,
      examSummary,
      unusedTopicCount: topicMap.size,
    });
  } catch (err) {
    console.error('GET /analytics/overview error:', err);
    res.status(500).json({ error: 'Failed to load analytics.' });
  }
});

apiRouter.get('/results/export.csv', requireAuth, requireRoles('admin', 'examiner'), async (req: AuthRequest, res) => {
  const s = req.session!;
  if (!s.institutionId) {
    res.status(400).send('No institution');
    return;
  }
  try {
    const rows = await db
      .select({
        examTitle: exams.title,
        candidateName: profiles.fullName,
        candidateEmail: profiles.email,
        studentCode: profiles.studentCode,
        totalMarks: results.totalMarks,
        obtainedMarks: results.obtainedMarks,
        correctCount: results.correctCount,
        incorrectCount: results.incorrectCount,
        unansweredCount: results.unansweredCount,
        percentage: results.percentage,
        passed: results.passed,
        evaluationStatus: results.evaluationStatus,
        isPublished: results.isPublished,
        submittedAt: attempts.submittedAt,
      })
      .from(results)
      .innerJoin(exams, eq(results.examId, exams.id))
      .innerJoin(attempts, eq(results.attemptId, attempts.id))
      .innerJoin(profiles, eq(results.candidateProfileId, profiles.id))
      .where(eq(exams.institutionId, s.institutionId))
      .orderBy(desc(attempts.submittedAt));

    const header = [
      'Exam Title',
      'Candidate Name',
      'Candidate Email',
      'Student Code',
      'Obtained Marks',
      'Total Marks',
      'Correct',
      'Incorrect',
      'Unanswered',
      'Percentage',
      'Status',
      'Evaluation',
      'Published',
      'Submitted At',
    ].join(',');

    const lines = rows.map((r) =>
      [
        r.examTitle,
        r.candidateName,
        r.candidateEmail,
        r.studentCode,
        r.obtainedMarks,
        r.totalMarks,
        r.correctCount,
        r.incorrectCount,
        r.unansweredCount,
        `${r.percentage}%`,
        r.passed ? 'Pass' : 'Fail',
        r.evaluationStatus,
        r.isPublished ? 'Yes' : 'No',
        r.submittedAt ? new Date(r.submittedAt).toISOString() : '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="examify-results.csv"');
    res.send([header, ...lines].join('\n'));
  } catch (err) {
    console.error('CSV export error:', err);
    res.status(500).json({ error: 'Failed to export CSV.' });
  }
});
