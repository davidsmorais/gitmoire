import { useSettings } from '@/features/settings/store';
import { SettingCard } from '@/features/settings/SettingCard';
import { RolePicker } from './RolePicker';

export function OrchestrationRolesCard() {
  const roles = useSettings((s) => s.orchestraRoles);
  const setRole = useSettings((s) => s.setOrchestraRole);
  return (
    <SettingCard
      title="Orchestration roles"
      description="Which agent CLI and model plays each role when you orchestrate a task. The orchestrator owns the session, splits the work and spawns the planner, workers, reviewer and fixer; the fixer closes the review loop. You can override these per session in the Orchestrator dialog. Model names are passed to the CLI as --model; leave blank for its default."
    >
      <RolePicker value={roles} onChange={setRole} />
    </SettingCard>
  );
}
