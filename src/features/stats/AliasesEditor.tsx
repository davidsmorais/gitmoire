import { useState } from 'react';
import { X } from 'lucide-react';
import { Button, Input } from '@darkmagicstudios/design-system';
import { useSettings } from '@/features/settings/store';

interface AliasesEditorProps {
  onChanged: () => void;
}

export function AliasesEditor({ onChanged }: AliasesEditorProps) {
  const aliases = useSettings((s) => s.statsAliases);
  const setAliases = useSettings((s) => s.setStatsAliases);
  const [draft, setDraft] = useState('');

  const add = () => {
    const email = draft.trim();
    if (!email.includes('@')) return;
    setAliases([...aliases, email]);
    setDraft('');
    onChanged();
  };

  const remove = (email: string) => {
    setAliases(aliases.filter((alias) => alias !== email));
    onChanged();
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">
        Your configured git email is always counted. Add other emails you commit with so they count as you.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {aliases.map((alias) => (
          <span key={alias} className="flex items-center gap-1 rounded-md bg-surface-raised px-2 py-0.5 text-xs">
            <span className="max-w-56 truncate">{alias}</span>
            <button
              type="button"
              aria-label={`Remove ${alias}`}
              className="text-faint hover:text-foreground"
              onClick={() => remove(alias)}
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="alias@example.com"
          className="h-8 max-w-72 text-xs"
        />
        <Button type="submit" variant="outline" size="sm" disabled={!draft.includes('@')}>
          Add alias
        </Button>
      </form>
    </div>
  );
}
