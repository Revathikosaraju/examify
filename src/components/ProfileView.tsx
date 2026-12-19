import { useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import type { SessionProfile } from '../types.ts';

interface ProfileViewProps {
  profile: SessionProfile;
  onRefreshSession: () => Promise<void>;
}

export function ProfileView({ profile, onRefreshSession }: ProfileViewProps) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [department, setDepartment] = useState(profile.department);
  const [studentCode, setStudentCode] = useState(profile.studentCode);
  const [saving, setSaving] = useState(false);

  const [instName, setInstName] = useState('');
  const [instCode, setInstCode] = useState('');
  const [inviteToken, setInviteToken] = useState('');

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, department, studentCode }),
      });
      await onRefreshSession();
      setMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInstitution = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/api/institutions', {
        method: 'POST',
        body: JSON.stringify({ name: instName, code: instCode }),
      });
      setInstName('');
      setInstCode('');
      await onRefreshSession();
      setMessage('Institution created. You are now its Administrator.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create institution.');
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: inviteToken }),
      });
      setInviteToken('');
      await onRefreshSession();
      setMessage('Invitation accepted. Your role and institution access have been updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired invitation code.');
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#213B58]">Account Profile</h1>
        <p className="text-sm text-[#556C86] mt-1">
          {profile.email} · {profile.role.charAt(0).toUpperCase() + profile.role.slice(1)}
        </p>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-sm text-[#B42318]">
          {error}
        </div>
      )}
      {message && (
        <div className="px-4 py-3 rounded-lg bg-[#DCEBFA]/70 border border-[#B8D4F0] text-sm text-[#213B58]">
          {message}
        </div>
      )}

      <form onSubmit={handleSaveProfile} className="p-6 bg-white border border-[#D9E4F0] rounded-xl space-y-4">
        <h2 className="text-sm font-semibold text-[#213B58]">Personal Details</h2>
        <div>
          <label className="block text-xs font-medium text-[#556C86] mb-1">Full Name</label>
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#556C86] mb-1">Department</label>
            <input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#556C86] mb-1">Student / Faculty Code</label>
            <input
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg font-mono"
            />
          </div>
        </div>
        <div className="pt-1">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-[#3776B5] hover:bg-[#2B5E92] rounded-lg cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>

      {!profile.isDemo && !profile.institutionId && (
        <div className="grid sm:grid-cols-2 gap-5">
          <form onSubmit={handleCreateInstitution} className="p-5 bg-white border border-[#D9E4F0] rounded-xl space-y-3">
            <h2 className="text-sm font-semibold text-[#213B58]">Create Your Institution</h2>
            <p className="text-xs text-[#556C86]">Register as Administrator for a new college or training institute.</p>
            <input
              required
              value={instName}
              onChange={(e) => setInstName(e.target.value)}
              placeholder="Institution name"
              className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg"
            />
            <input
              required
              value={instCode}
              onChange={(e) => setInstCode(e.target.value)}
              placeholder="Short code (e.g. MIT-CS)"
              className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg uppercase"
            />
            <button type="submit" className="w-full py-2 text-sm font-medium text-white bg-[#3776B5] rounded-lg cursor-pointer">
              Create Institution
            </button>
          </form>

          <form onSubmit={handleAcceptInvite} className="p-5 bg-white border border-[#D9E4F0] rounded-xl space-y-3">
            <h2 className="text-sm font-semibold text-[#213B58]">Accept Faculty Invitation</h2>
            <p className="text-xs text-[#556C86]">Enter an invitation code provided by your Institution Administrator.</p>
            <input
              required
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="Invitation token"
              className="w-full px-3 py-2 text-sm border border-[#D9E4F0] rounded-lg font-mono"
            />
            <button type="submit" className="w-full py-2 text-sm font-medium text-[#213B58] bg-[#DCEBFA] rounded-lg cursor-pointer">
              Join Institution
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
