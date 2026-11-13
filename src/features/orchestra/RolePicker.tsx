import { AgentModelPicker } from './AgentModelPicker';
import { ROLE_IDS, ROLE_META, type OrchestraRoles, type RoleChoice, type RoleId } from './roles';

export function RolePicker({
  value,
  onChange,
}: {
  value: OrchestraRoles;
  onChange: (role: RoleId, patch: Partial<RoleChoice>) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {ROLE_IDS.map((role) => (
        <div
          key={role}
          className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)] items-center gap-2 rounded-md border border-border-subtle bg-surface-raised/40 px-3 py-2"
        >
          <span className="min-w-0 leading-tight" title={ROLE_META[role].hint}>
            <span className="block truncate text-sm font-medium text-foreground">{ROLE_META[role].label}</span>
            <span className="block truncate text-[10px] text-faint">{ROLE_META[role].hint}</span>
          </span>
          <AgentModelPicker
            label={ROLE_META[role].label}
            value={value[role]}
            onChange={(patch) => onChange(role, patch)}
          />
        </div>
      ))}
    </div>
  );
}
