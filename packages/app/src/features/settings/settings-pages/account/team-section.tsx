import { useCallback, useEffect, useRef, useState } from 'react';
import { LuUsers } from 'react-icons/lu';

import { can, ROLES, type Role, type TenantMembers, type TenantSummary } from '@midnite/studio-shared';

import { SelectField } from '../../../../components/form/select-field';
import { SettingsAccordion } from '../../settings-section';
import { BUTTON, INPUT } from './account-styles';

const ROLE_LABEL: Record<Role, string> = { viewer: 'Viewer', editor: 'Editor', admin: 'Admin' };
const ROLE_OPTIONS = ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role] }));

const tenantsBridge = () => (typeof window === 'undefined' ? undefined : window.midniteStudio?.tenants);

/**
 * Settings ▸ Account ▸ Team (Phase 156 Theme D, carried over from Theme F): the members of the current
 * workspace with their roles. Admins get an invite field and a role select per member; a workspace
 * switcher appears once the user belongs to more than one. The controls follow `can(role, action)`;
 * the server decides either way (`rbac.ts`), and its refusals come back as a line of text.
 */
export function TeamSection({
  userId,
  onWorkspaceChange,
}: {
  userId: string;
  /** Told when a switch has changed the default tenant (so Plan can follow it). */
  onWorkspaceChange?: (tenant: Pick<TenantSummary, 'id' | 'role'>) => void;
}) {
  const [tenants, setTenants] = useState<TenantSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [members, setMembers] = useState<TenantMembers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('viewer');
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [teamName, setTeamName] = useState('');
  /** The tenant whose members may land: an answer for any other (a slow one, after a switch) is dropped. */
  const shown = useRef<string | null>(null);
  shown.current = selected;

  const loadTenants = useCallback(async () => {
    const bridge = tenantsBridge();
    if (!bridge) return;
    const result = await bridge.list();
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setTenants(result.value);
    setSelected((current) =>
      current !== null && result.value.some((t) => t.id === current)
        ? current
        : (result.value.find((t) => t.isDefault) ?? result.value[0])?.id ?? null,
    );
  }, []);

  const loadMembers = useCallback(async (tenantId: string) => {
    const bridge = tenantsBridge();
    if (!bridge) return;
    const result = await bridge.members({ tenantId });
    if (shown.current !== tenantId) return;
    if (result.ok) setMembers(result.value);
    else setError(result.message);
  }, []);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  useEffect(() => {
    if (selected !== null) void loadMembers(selected);
  }, [selected, loadMembers]);

  if (!tenantsBridge()) return null;
  const tenant = tenants?.find((t) => t.id === selected) ?? null;
  const role = tenant?.role ?? 'viewer';
  const canInvite = tenant?.kind === 'team' && can(role, 'members.invite');
  const canSetRole = tenant?.kind === 'team' && can(role, 'members.updateRole');

  const switchTo = async (tenantId: string) => {
    const bridge = tenantsBridge();
    const next = tenants?.find((t) => t.id === tenantId);
    if (!bridge || !next) return;
    setError(null);
    const result = await bridge.setDefault({ tenantId });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setSelected(tenantId);
    setMembers(null);
    setInviteLink(null);
    onWorkspaceChange?.({ id: next.id, role: next.role });
  };

  const invite = async () => {
    const bridge = tenantsBridge();
    if (!bridge || !tenant || inviteEmail.trim() === '') return;
    setError(null);
    const result = await bridge.invite({ tenantId: tenant.id, email: inviteEmail.trim(), role: inviteRole });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setInviteLink(result.value.link);
    setInviteEmail('');
  };

  const setMemberRole = async (memberId: string, next: Role) => {
    const bridge = tenantsBridge();
    if (!bridge || !tenant) return;
    setError(null);
    const result = await bridge.setRole({ tenantId: tenant.id, userId: memberId, role: next });
    if (!result.ok) setError(result.message);
    await loadMembers(tenant.id);
  };

  const createTeam = async () => {
    const bridge = tenantsBridge();
    if (!bridge || teamName.trim() === '') return;
    setError(null);
    const result = await bridge.create({ name: teamName.trim() });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setTeamName('');
    await loadTenants();
    setSelected(result.value.id);
  };

  return (
    <SettingsAccordion title="Team" icon={<LuUsers className="h-4 w-4" />} defaultOpen>
      <div className="flex flex-col gap-3 p-3 text-xs">
        {tenants !== null && tenants.length > 1 && tenant && (
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Workspace</span>
            <div className="w-64">
              <SelectField
                label="Workspace"
                value={tenant.id}
                onChange={(id) => void switchTo(id)}
                options={tenants.map((t) => ({ value: t.id, label: t.name }))}
              />
            </div>
          </label>
        )}

        {members && (
          <ul className="flex flex-col gap-1" aria-label="Members">
            {members.members.map((member) => (
              <li key={member.userId} className="flex items-center gap-2 rounded-md border border-border/60 bg-card/50 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate">
                  {member.name ? (
                    <>
                      <span className="text-foreground">{member.name}</span>{' '}
                      <span className="text-muted-foreground">{member.email}</span>
                    </>
                  ) : (
                    <span className="text-foreground">{member.email}</span>
                  )}
                  {member.userId === userId && <span className="text-muted-foreground"> (you)</span>}
                </span>
                {canSetRole && member.userId !== userId ? (
                  <div className="w-24 shrink-0">
                    <SelectField
                      label={`Role for ${member.email}`}
                      value={member.role}
                      onChange={(next) => void setMemberRole(member.userId, next)}
                      options={ROLE_OPTIONS}
                    />
                  </div>
                ) : (
                  <span className="text-muted-foreground">{ROLE_LABEL[member.role]}</span>
                )}
              </li>
            ))}
          </ul>
        )}

        {canInvite && (
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void invite();
            }}
          >
            <input
              type="email"
              aria-label="Invite by email"
              placeholder="name@example.com"
              className={INPUT}
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
            />
            <div className="w-24 shrink-0">
              <SelectField label="Invite role" value={inviteRole} onChange={setInviteRole} options={ROLE_OPTIONS} />
            </div>
            <button type="submit" className={BUTTON} disabled={inviteEmail.trim() === ''}>
              Invite
            </button>
          </form>
        )}
        {inviteLink && (
          <p className="text-muted-foreground">
            Invite link (valid 7 days): <code className="select-all text-foreground">{inviteLink}</code>
          </p>
        )}

        {tenant?.kind === 'personal' && (
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void createTeam();
            }}
          >
            <input
              aria-label="New team name"
              placeholder="Team name"
              className={INPUT}
              value={teamName}
              onChange={(event) => setTeamName(event.target.value)}
            />
            <button type="submit" className={BUTTON} disabled={teamName.trim() === ''}>
              Create a team
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </SettingsAccordion>
  );
}
