import { useCallback, useEffect, useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { SessionProfile } from '../types.ts';

interface Member {
  id: number;
  email: string;
  fullName: string;
  role: string;
  department: string;
  studentCode: string;
  createdAt: string;
}

interface Invitation {
  id: number;
  email: string;
  role: string;
  token: string;
  status: string;
  createdAt: string;
  expiresAt: string;
}

interface AuditEntry {
  id: number;
  action: string;
  entityType: string;
  entityId: string;
  actorName: string | null;
  createdAt: string;
}

interface AdminViewProps {
  profile: SessionProfile;
}

export function AdminView({ profile }: AdminViewProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'examiner' | 'admin'>('examiner');
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{
        members: Member[];
        invitations: Invitation[];
        auditLogs: AuditEntry[];
      }>('/api/institution/members');
      setMembers(data.members);
      setInvitations(data.invitations);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load institution records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await apiRequest('/api/institution/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: invEmail, role: invRole }),
      });
      setInvEmail('');
      setNotice('Invitation code generated. Share it with the faculty member to accept.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invitation.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">Institution & Access</h1>
        <p className="text-sm text-[#556C86] mt-1">
          {profile.institutionName || 'No institution assigned'} · Examiners and administrators require explicit invitations.
        </p>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-lg bg-[#DCEBFA]/70 border border-[#B8D4F0] text-sm text-[#213B58]">
          {notice}
        </div>
      )}

      {profile.role === 'admin' && (
        <form onSubmit={handleInvite} className="p-5 bg-white border border-[#D9E4F0] rounded-xl space-y-4">
          <h2 className="text-sm font-semibold text-[#213B58]">Invite Examiner or Administrator</h2>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              required
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
              placeholder="faculty@university.edu"
              className="flex-1 px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
            />
            <select
              value={invRole}
              onChange={(e) => setInvRole(e.target.value as 'examiner' | 'admin')}
              className="px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg bg-white"
            >
              <option value="examiner">Examiner / Faculty</option>
              <option value="admin">Administrator</option>
            </select>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              Generate Invite
            </button>
          </div>

          {invitations.length > 0 && (
            <div className="pt-3 border-t border-[#EBF1F7] divide-y divide-[#EBF1F7]">
              {invitations.map((inv) => (
                <div key={inv.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-medium text-[#213B58]">{inv.email}</span>
                    <span className="text-[#556C86] ml-2 capitalize">· {inv.role} · {inv.status}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(inv.token);
                      setNotice(`Copied invite code for ${inv.email}`);
                    }}
                    className="inline-flex items-center gap-1.5 font-mono text-[#3776B5] hover:underline cursor-pointer"
                  >
                    {inv.token.slice(0, 12)}...
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      {/* Members Table */}
      <div className="bg-white border border-[#D9E4F0] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D9E4F0] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#213B58]">Members</h2>
          <span className="text-xs text-[#556C86] tabular-nums">{members.length} total</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#F5F8FC] border-b border-[#D9E4F0] text-xs font-medium text-[#556C86]">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Code</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBF1F7]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[#556C86]">Loading members...</td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F5F8FC]/60">
                    <td className="py-3 px-4 font-medium text-[#213B58] whitespace-nowrap">{m.fullName}</td>
                    <td className="py-3 px-4 text-[#556C86] whitespace-nowrap">{m.email}</td>
                    <td className="py-3 px-4 capitalize text-[#213B58] whitespace-nowrap">{m.role}</td>
                    <td className="py-3 px-4 text-[#556C86] whitespace-nowrap">{m.department || '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#556C86] whitespace-nowrap">{m.studentCode || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Logs (Admin) */}
      {profile.role === 'admin' && auditLogs.length > 0 && (
        <div className="bg-white border border-[#D9E4F0] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D9E4F0]">
            <h2 className="text-sm font-semibold text-[#213B58]">Recent Institution Activity</h2>
          </div>
          <div className="divide-y divide-[#EBF1F7] text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[#213B58]">
                  <span className="font-medium">{log.actorName || 'System'}</span>
                  <span className="text-[#556C86]"> · {log.action} · {log.entityType} #{log.entityId}</span>
                </div>
                <span className="text-[#768BA3] font-mono tabular-nums">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
