import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
} from '@darkmagicstudios/design-system';
import { summonShortcutLabel } from '@/shared/summonShortcut';
import { AgentIcon } from './AgentIcon';
import { AGENT_SHORTCUT_CHOICES, DEVICON_AGENT_IDS } from './agentStyle';
import { AgentStyleEditor, type AgentStylePatch } from './AgentStyleEditor';
import type { WizardAvatar } from './wizard/types';

export interface AgentStyleCardProps {
  seed: string;
  title: string;
  subtitle: string;
  color: string;
  icon: string;
  avatar: WizardAvatar | undefined;
  shortcut: string;
  clash?: string;
  onStyleChange: (patch: AgentStylePatch) => void;
  onShortcutChange: (shortcut: string) => void;
  trailing?: ReactNode;
}

export function AgentStyleCard({
  seed,
  title,
  subtitle,
  color,
  icon,
  avatar,
  shortcut,
  clash,
  onStyleChange,
  onShortcutChange,
  trailing,
}: AgentStyleCardProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="flex flex-col rounded-md border border-border-subtle bg-surface-raised/40 px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <AgentIcon color={color} icon={icon} avatar={avatar} className="size-8 rounded-md text-base" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm text-foreground">{title}</p>
          <p className="truncate font-mono text-[11px] text-faint">{subtitle}</p>
          {clash && <p className="text-[11px] text-warning">Shortcut also used by {clash}</p>}
        </div>
        <Select
          value={shortcut || '__none'}
          onValueChange={(value) => onShortcutChange(value === '__none' ? '' : value)}
        >
          <SelectTrigger aria-label={`Summon shortcut for ${title}`} className="h-7 w-36 font-mono text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AGENT_SHORTCUT_CHOICES.map((choice) => (
              <SelectItem key={choice || '__none'} value={choice || '__none'}>
                {summonShortcutLabel(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <SlidersHorizontal className="size-3.5" />
          Style
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        </Button>
        {trailing}
      </div>
      {open && (
        <div id={panelId} className="mt-2.5">
          <AgentStyleEditor
            seed={seed}
            name={title}
            color={color}
            icon={icon}
            avatar={avatar}
            brandIcon={DEVICON_AGENT_IDS.includes(seed)}
            onChange={onStyleChange}
          />
        </div>
      )}
    </div>
  );
}
