import { useEffect } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from '@darkmagicstudios/design-system';
import { useAgents } from '@/features/agents/store';
import { filterModels, modelEntry, useCliModels } from './cliModels';
import { supportsModel } from './roles';

const DEFAULT_AGENT = '__default';
const MENU_LIMIT = 80;

export interface AgentModelChoice {
  agent: string;
  model: string;
}

function ModelField({
  label,
  agentId,
  value,
  onChange,
}: {
  label: string;
  agentId: string;
  value: string;
  onChange: (model: string) => void;
}) {
  const entry = useCliModels((s) => modelEntry(s.byAgent, agentId));
  const load = useCliModels((s) => s.load);
  const modelOk = supportsModel(agentId);
  const { shown, hidden } = filterModels(entry.models, value, MENU_LIMIT);
  const loading = entry.status === 'loading';

  return (
    <div className="relative min-w-0">
      <Input
        aria-label={`${label} model`}
        value={value}
        disabled={!modelOk}
        placeholder={modelOk ? 'Default model' : 'Not selectable'}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 pr-7 text-xs"
      />
      {modelOk && (
        <DropdownMenu onOpenChange={(open) => open && void load(agentId)}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`${label} model list`}
              className="absolute right-0.5 top-1/2 size-6 -translate-y-1/2"
            >
              {loading ? <Spinner size={12} /> : <ChevronDown className="size-3.5 text-muted" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-72 w-72 overflow-y-auto">
            <DropdownMenuItem onClick={() => onChange('')}>Default model</DropdownMenuItem>
            <DropdownMenuSeparator />
            {shown.map((model) => (
              <DropdownMenuItem key={model.id} onClick={() => onChange(model.id)} className="flex-col items-start gap-0">
                <span className="w-full truncate font-mono text-xs">{model.id}</span>
                {model.label !== model.id && (
                  <span className="w-full truncate text-[10px] text-faint">{model.label}</span>
                )}
              </DropdownMenuItem>
            ))}
            {hidden > 0 && (
              <p className="px-2 py-1 text-[10px] text-faint">{hidden} more. Keep typing to narrow the list.</p>
            )}
            {!loading && shown.length === 0 && (
              <p className="px-2 py-1.5 text-[11px] text-faint">
                {entry.status === 'error'
                  ? `Could not list models: ${entry.error ?? 'unknown error'}`
                  : entry.models.length === 0
                    ? 'This CLI does not list its models. Type a model name instead.'
                    : 'No model matches what you typed.'}
              </p>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                void load(agentId, true);
              }}
            >
              <RefreshCw className="size-3.5" /> Refresh list
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export function AgentModelPicker({
  label,
  value,
  onChange,
  className,
}: {
  label: string;
  value: AgentModelChoice;
  onChange: (patch: Partial<AgentModelChoice>) => void;
  className?: string;
}) {
  const detected = useAgents((s) => s.detected);
  const ensureDetected = useAgents((s) => s.ensureDetected);
  const load = useCliModels((s) => s.load);
  const effective = value.agent || detected[0]?.id || '';

  useEffect(() => {
    void ensureDetected();
  }, [ensureDetected]);

  useEffect(() => {
    if (effective) void load(effective);
  }, [effective, load]);

  return (
    <div className={cn('grid grid-cols-2 gap-2', className)}>
      <Select
        value={value.agent || DEFAULT_AGENT}
        onValueChange={(next) => onChange({ agent: next === DEFAULT_AGENT ? '' : next, model: '' })}
      >
        <SelectTrigger aria-label={`${label} provider`} className="h-7 text-xs">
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
      <ModelField label={label} agentId={effective} value={value.model} onChange={(model) => onChange({ model })} />
    </div>
  );
}
