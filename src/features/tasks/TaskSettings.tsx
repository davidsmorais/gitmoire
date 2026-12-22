import { LinearSettings } from '@/features/linear/LinearSettings';
import {
  DEFAULT_TASK_BRANCH_TEMPLATE,
  useSettings,
} from '@/features/settings/store';
import { Field, SettingCard, SettingRow } from '@/features/settings/SettingCard';
import { Input, Switch } from '@darkmagicstudios/design-system';
import { listTaskProviders } from '@darkmagicstudios/core';

export function TaskBranchTemplateCard() {
  const template = useSettings((s) => s.taskBranchTemplate);
  const setTaskBranchTemplate = useSettings((s) => s.setTaskBranchTemplate);
  return (
    <SettingCard
      title="Branch from task"
      description="When you create a branch from a task, gitmoire formats the name with these tokens: {id} uses the task key when present, otherwise the task id; {slug} is a git-safe slug of the title."
    >
      <Field label="Branch template">
        <Input
          value={template}
          onChange={(event) => setTaskBranchTemplate(event.target.value)}
          placeholder={DEFAULT_TASK_BRANCH_TEMPLATE}
        />
      </Field>
    </SettingCard>
  );
}

export function TaskProvidersCard() {
  const setTaskProviderDisabled = useSettings((s) => s.setTaskProviderDisabled);
  const isTaskProviderDisabled = useSettings((s) => s.isTaskProviderDisabled);
  const providers = listTaskProviders();
  return (
    <SettingCard title="Task providers" description="Turn providers off without removing their credentials.">
      <div className="flex flex-col gap-2">
        {providers.map((provider) => (
          <SettingRow
            key={provider.meta.id}
            title={provider.meta.label}
            description={provider.meta.description}
            control={
              <Switch
                checked={!isTaskProviderDisabled(provider.meta.id)}
                onCheckedChange={(checked) => setTaskProviderDisabled(provider.meta.id, !checked)}
              />
            }
          />
        ))}
      </div>
    </SettingCard>
  );
}

export function TaskSettings({ mainPath }: { mainPath?: string | null }) {
  return <LinearSettings mainPath={mainPath} />;
}