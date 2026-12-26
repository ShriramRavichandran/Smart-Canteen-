import { useCallback, useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateTime } from '../lib/format.ts';
import type {
  AuditLogRecord,
  MeResponse,
  TeamMemberRecord,
} from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface AuditLogViewProps {
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function AuditLogView({ onToast }: AuditLogViewProps) {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await authFetch('/api/audit-logs');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load audit log.');
        if (active) setLogs((data.logs ?? []) as AuditLogRecord[]);
      } catch (err: unknown) {
        onToast(err instanceof Error ? err.message : 'Could not load audit log.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [onToast]);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-5 py-4">
        <h2 className="font-display text-base font-semibold text-slate-900">Activity &amp; Audit Log</h2>
        <p className="text-xs text-slate-500">
          Permanent record of item changes, price revisions, sales edits, and access updates.
        </p>
      </div>
      {loading ? (
        <div className="p-6 text-sm text-slate-500">Loading audit trail...</div>
      ) : logs.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500">No actions recorded yet.</div>
      ) : (
        <div className="divide-y divide-slate-100">
          {logs.map((log) => (
            <div key={log.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-slate-900">{log.summary}</p>
                <p className="text-xs text-slate-500">
                  {log.entityType} · {log.userEmail} ({log.userRole})
                </p>
              </div>
              <span className="font-mono text-xs text-slate-400 shrink-0 tabular-nums">
                {formatDateTime(log.createdAt)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface SettingsViewProps {
  me: MeResponse;
  onUpdated: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function SettingsView({ me, onUpdated, onToast }: SettingsViewProps) {
  const isOwner = me.user.role === 'OWNER';

  const [name, setName] = useState(me.business.name);
  const [address, setAddress] = useState(me.business.address);
  const [phone, setPhone] = useState(me.business.phone);
  const [lowStockDefault, setLowStockDefault] = useState(String(me.business.lowStockDefault));
  const [savingBiz, setSavingBiz] = useState(false);

  const [members, setMembers] = useState<TeamMemberRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'MANAGER' | 'CASHIER'>('CASHIER');
  const [savingMember, setSavingMember] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<TeamMemberRecord | null>(null);
  const [removing, setRemoving] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!isOwner) return;
    try {
      const res = await authFetch('/api/team');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load staff list.');
      setMembers((data.members ?? []) as TeamMemberRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not load staff list.', 'error');
    }
  }, [isOwner, onToast]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBiz(true);
    try {
      const res = await authFetch('/api/business', {
        method: 'PUT',
        body: JSON.stringify({
          name: name.trim(),
          address: address.trim(),
          phone: phone.trim(),
          lowStockDefault: Number(lowStockDefault) || 10,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save canteen settings.');
      onUpdated();
      onToast('Canteen profile saved.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSavingBiz(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setSavingMember(true);
    try {
      const res = await authFetch('/api/team', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save staff access.');
      setInviteEmail('');
      await loadTeam();
      onToast(`Assigned ${inviteRole} access to ${inviteEmail.trim()}.`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not add staff member.', 'error');
    } finally {
      setSavingMember(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const res = await authFetch(`/api/team/${removeTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to remove member.');
      const email = removeTarget.email;
      setRemoveTarget(null);
      await loadTeam();
      onToast(`Removed access for ${email}.`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to remove member.', 'error');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Canteen Profile */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">Canteen Profile</h2>
        <p className="mt-1 text-xs text-slate-500">
          Currency: Indian Rupee (₹ INR) · Workspace role: {me.user.role}
        </p>

        <form onSubmit={handleSaveBusiness} className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Canteen Name</label>
            <input
              type="text"
              required
              disabled={!isOwner}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm disabled:bg-slate-50 disabled:text-slate-500 focus:border-[#0F5132] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Address / Location</label>
            <input
              type="text"
              disabled={!isOwner}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop address or campus block"
              className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm disabled:bg-slate-50 disabled:text-slate-500 focus:border-[#0F5132] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Contact Phone</label>
              <input
                type="text"
                disabled={!isOwner}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98..."
                className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm disabled:bg-slate-50 disabled:text-slate-500 focus:border-[#0F5132] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Default Min Stock</label>
              <input
                type="number"
                min="1"
                disabled={!isOwner}
                value={lowStockDefault}
                onChange={(e) => setLowStockDefault(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums disabled:bg-slate-50 disabled:text-slate-500 focus:border-[#0F5132] focus:outline-none"
              />
            </div>
          </div>

          {isOwner && (
            <button
              type="submit"
              disabled={savingBiz}
              className="min-h-[44px] rounded-lg bg-[#0F5132] px-5 py-2 text-sm font-medium text-white hover:bg-[#146C43] disabled:opacity-60"
            >
              {savingBiz ? 'Saving...' : 'Save Settings'}
            </button>
          )}
        </form>
      </section>

      {/* Multi-User Access */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">Staff Access &amp; Roles</h2>
        <p className="mt-1 text-xs text-slate-500">
          Add Google email addresses to share this canteen ledger with Managers or Cashiers.
        </p>

        {!isOwner ? (
          <p className="mt-5 text-sm text-slate-600">
            Only the canteen Owner can add or remove staff members.
          </p>
        ) : (
          <>
            <form onSubmit={handleAddMember} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="staff@gmail.com"
                className="min-h-[44px] flex-1 rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'MANAGER' | 'CASHIER')}
                className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-[#0F5132] focus:outline-none"
              >
                <option value="CASHIER">Cashier</option>
                <option value="MANAGER">Manager</option>
              </select>
              <button
                type="submit"
                disabled={savingMember}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43] whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                Grant
              </button>
            </form>

            <div className="mt-5 divide-y divide-slate-100">
              {members.map((member) => (
                <div key={member.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{member.email}</p>
                    <p className="text-xs text-slate-500">
                      {member.role} · {member.joined ? 'Active' : 'Pending first sign-in'}
                    </p>
                  </div>
                  {member.role !== 'OWNER' && (
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(member)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                      aria-label={`Remove ${member.email}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove staff access?"
        description={`${removeTarget?.email ?? ''} will no longer be able to access this canteen ledger. Past records they entered remain preserved.`}
        confirmLabel="Remove Access"
        tone="danger"
        loading={removing}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
