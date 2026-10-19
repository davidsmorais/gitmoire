import { useId, useState } from 'react';
import { ChevronDown, Wand2 } from 'lucide-react';
import { Button, cn } from '@darkmagicstudios/design-system';
import { WizardBuilder } from './WizardBuilder';
import type { WizardAvatar } from './types';

export interface AgentAvatarEditorProps {
  seed: string;
  name: string;
  avatar: WizardAvatar | undefined;
  onChange: (next: WizardAvatar | undefined) => void;
}

export function AgentAvatarEditor({ seed, name, avatar, onChange }: AgentAvatarEditorProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="self-start"
      >
        <Wand2 className="size-3.5" />
        {avatar ? 'Edit wizard avatar' : 'Build a wizard avatar'}
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
      </Button>
      {open && (
        <div id={panelId} className="rounded-md border border-border-subtle bg-surface-raised/40 p-3">
          <WizardBuilder value={avatar} seed={seed} name={name} onChange={onChange} />
        </div>
      )}
    </div>
  );
}
