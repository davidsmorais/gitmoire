import { useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@darkmagicstudios/design-system';
import { useAgents } from '@/features/agents/store';
import {
  ROLE_IDS,
  ROLE_META,
  modelSuggestions,
  supportsModel,
  type OrchestraRoles,
  type RoleChoice,
  type RoleId,
} from './roles';

const DEFAULT_AGENT = '__default';

export function RolePicker({
  value,
  onChange,
}: {
  value: OrchestraRoles;
  onChange: (role: RoleId, patch: Partial<RoleChoice>) => void;
}) {
  const detected = useAgents((s) => s.detected);
  const ensureDetected = useAgents((s) => s.ensureDetected);

  useEffect(() => {
    void ensureDetected();
  }, [ensureDetected]);

  return (
    <div className="flex flex-col gap-2">
      {ROLE_IDS.map((role) => {
        const choice = value[role];
        const effective = choice.agent || detected[0]?.id || '';
        const modelOk = supportsModel(effective);
        const suggestions = modelSuggestions(effective);
        return (
          <div
            key={role}
            className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 rounded-md border border-border-subtle bg-surface-raised/40 px-3 py-2"
          >
            <span className="min-w-0 leading-tight" title={ROLE_META[role].hint}>
              <span className="block truncate text-sm font-medium text-foreground">{ROLE_META[role].label}</span>
              <span className="block truncate text-[10px] text-faint">{ROLE_META[role].hint}</span>
            </span>
            <Select
              value={choice.agent || DEFAULT_AGENT}
              onValueChange={(next) =>
                onChange(role, { agent: next === DEFAULT_AGENT ? '' : next, model: '' })
              }
            >
              <SelectTrigger aria-label={`${ROLE_META[role].label} provider`} className="h-7 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT_AGENT}>
                  First detected{detected[0] ? ` (${detected[0].label})` : ''}
                </SelectItem>
                {detected.map((agent) => (
                  <SelectItem key={agent.id} value={agent.id}>
                    {agent.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative min-w-0">
              <Input
                aria-label={`${ROLE_META[role].label} model`}
                value={choice.model}
                disabled={!modelOk}
                placeholder={modelOk ? 'Default model' : 'Not selectable'}
                onChange={(e) => onChange(role, { model: e.target.value })}
                className={suggestions.length ? 'h-7 pr-7 text-xs' : 'h-7 text-xs'}
              />
              {modelOk && suggestions.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${ROLE_META[role].label} model suggestions`}
                      className="absolute right-0.5 top-1/2 size-6 -translate-y-1/2"
                    >
                      <ChevronDown className="size-3.5 text-muted" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onChange(role, { model: '' })}>Default model</DropdownMenuItem>
                    {suggestions.map((model) => (
                      <DropdownMenuItem key={model} onClick={() => onChange(role, { model })}>
                        <span className="font-mono text-xs">{model}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
