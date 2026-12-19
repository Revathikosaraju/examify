import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { institutions, memberships, profiles } from '../db/schema.ts';

const DEMO_SECRET = process.env['EXAMIFY_DEMO_SECRET'] || crypto.randomBytes(32).toString('hex');
const DEMO_TOKEN_PREFIX = 'exdemo.';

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

export interface AuthRequest extends Request {
  session?: SessionProfile;
}

interface DemoTokenPayload {
  role: UserRole;
  visitorKey: string;
  exp: number;
}

export function createDemoToken(role: UserRole, visitorKey: string): string {
  const safeKey = visitorKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'default';
  const payload: DemoTokenPayload = {
    role,
    visitorKey: safeKey,
    exp: Date.now() + 1000 * 60 * 60 * 24, // 24 hours
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', DEMO_SECRET).update(encoded).digest('base64url');
  return `${DEMO_TOKEN_PREFIX}${encoded}.${sig}`;
}

export function verifyDemoToken(token: string): DemoTokenPayload | null {
  if (!token.startsWith(DEMO_TOKEN_PREFIX)) return null;
  const body = token.slice(DEMO_TOKEN_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', DEMO_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as DemoTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (!['admin', 'examiner', 'candidate'].includes(parsed.role)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function resolveDemoProfile(payload: DemoTokenPayload): Promise<SessionProfile | null> {
  const demoInst = await db
    .select()
    .from(institutions)
    .where(eq(institutions.isDemo, true))
    .limit(1);

  if (!demoInst[0]) return null;
  const inst = demoInst[0];

  if (payload.role === 'admin') {
    const [row] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, 'demo-admin-nair'))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      avatarUrl: row.avatarUrl,
      institutionId: inst.id,
      institutionName: inst.name,
      role: 'admin',
      department: row.department,
      studentCode: row.studentCode,
      isDemo: true,
    };
  }

  if (payload.role === 'examiner') {
    const [row] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, 'demo-examiner-chen'))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      avatarUrl: row.avatarUrl,
      institutionId: inst.id,
      institutionName: inst.name,
      role: 'examiner',
      department: row.department,
      studentCode: row.studentCode,
      isDemo: true,
    };
  }

  // Isolated candidate demo profile per visitorKey so each visitor's practice attempts stay private
  const visitorUid = `demo-candidate-${payload.visitorKey}`;
  const visitorEmail = `demo-${payload.visitorKey}@practice.examify.local`;

  const [existing] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.uid, visitorUid))
    .limit(1);

  let profile = existing;
  if (!profile) {
    const inserted = await db
      .insert(profiles)
      .values({
        uid: visitorUid,
        email: visitorEmail,
        fullName: 'Maya Patel (Demo Candidate)',
        avatarUrl: '/src/assets/images/avatar_candidate_student_1797673696943.jpg',
        institutionId: inst.id,
        role: 'candidate',
        department: 'Computer Science',
        studentCode: 'DEMO-2026',
        isDemo: true,
      })
      .onConflictDoNothing()
      .returning();

    profile = inserted[0];
    if (!profile) {
      const [refetched] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.uid, visitorUid))
        .limit(1);
      profile = refetched;
    }

    if (profile) {
      await db
        .insert(memberships)
        .values({
          profileId: profile.id,
          institutionId: inst.id,
          role: 'candidate',
          status: 'active',
        })
        .onConflictDoNothing();
    }
  }

  if (!profile) return null;

  return {
    id: profile.id,
    uid: profile.uid,
    email: profile.email,
    fullName: profile.fullName,
    avatarUrl: profile.avatarUrl,
    institutionId: inst.id,
    institutionName: inst.name,
    role: 'candidate',
    department: profile.department,
    studentCode: profile.studentCode,
    isDemo: true,
  };
}

async function resolveFirebaseProfile(token: string): Promise<SessionProfile | null> {
  const decoded = await adminAuth.verifyIdToken(token);
  const uid = decoded.uid;
  const email = (decoded.email ?? `${uid}@firebase.local`).toLowerCase();
  const displayName = decoded.name || email.split('@')[0] || 'Examify Member';

  const [existing] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.uid, uid))
    .limit(1);

  let profile = existing;
  if (!profile) {
    const inserted = await db
      .insert(profiles)
      .values({
        uid,
        email,
        fullName: displayName,
        avatarUrl: decoded.picture || null,
        role: 'candidate',
        isDemo: false,
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();
    profile = inserted[0];
  }

  if (!profile) return null;

  let instName: string | null = null;
  if (profile.institutionId) {
    const [inst] = await db
      .select()
      .from(institutions)
      .where(eq(institutions.id, profile.institutionId))
      .limit(1);
    instName = inst?.name ?? null;
  }

  return {
    id: profile.id,
    uid: profile.uid,
    email: profile.email,
    fullName: profile.fullName,
    avatarUrl: profile.avatarUrl,
    institutionId: profile.institutionId,
    institutionName: instName,
    role: profile.role,
    department: profile.department,
    studentCode: profile.studentCode,
    isDemo: false,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in or enter Demo Mode.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  try {
    if (token.startsWith(DEMO_TOKEN_PREFIX)) {
      const payload = verifyDemoToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Demo session expired. Please re-enter Demo Mode.' });
        return;
      }
      const session = await resolveDemoProfile(payload);
      if (!session) {
        res.status(503).json({ error: 'Demo environment is initializing. Please try again.' });
        return;
      }
      req.session = session;
      next();
      return;
    }

    const session = await resolveFirebaseProfile(token);
    if (!session) {
      res.status(401).json({ error: 'Unable to load user profile.' });
      return;
    }
    req.session = session;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
};

export const requireRoles = (...allowed: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.session.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
};
