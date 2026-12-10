import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  cn,
} from '@darkmagicstudios/design-system';
import { PartyPopper } from 'lucide-react';
import { appVersion, isTauri, openExternal } from '@/core/ipc';
import { renderMarkdown } from '@/features/editor/markdown';
import changelogRaw from '../../../CHANGELOG.md?raw';
import {
  findChangelogEntry,
  groupChangelog,
  parseChangelog,
  type ChangelogEntry,
} from './changelog';
import { useUpdater } from './store';

export function openWhatsNew(): void {
  useUpdater.getState().setWhatsNewOpen(true);
}

const openChangelogLink = (event: React.MouseEvent) => {
  const anchor = (event.target as HTMLElement).closest?.('a[data-md-link]') as HTMLAnchorElement | null;
  if (!anchor) return;
  event.preventDefault();
  const href = anchor.getAttribute('href') ?? '';
  if (/^(https?:\/\/|mailto:)/i.test(href)) void openExternal(href);
};

function EntryCard({
  entry,
  badge,
}: {
  entry: ChangelogEntry;
  badge?: 'latest' | 'current';
}) {
  const bodyHtml = useMemo(() => renderMarkdown(entry.body), [entry.body]);

  return (
    <section
      className={cn(
        'flex flex-col gap-1.5 rounded-md border px-3 py-2.5',
        badge ? 'border-primary/40 bg-primary/5' : 'border-border-subtle',
      )}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs font-semibold text-foreground">v{entry.version}</span>
        <span className="text-[10px] uppercase tracking-wide text-faint">patch</span>
        {badge === 'latest' && <Badge tone="primary">LATEST</Badge>}
        {badge === 'current' && <Badge tone="primary">This version</Badge>}
        {entry.date && <span className="text-[11px] text-faint">{entry.date}</span>}
      </header>
      <div
        className="text-xs leading-relaxed text-muted [overflow-wrap:anywhere] [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:text-xs [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:my-1.5 [&_p]:my-1.5 [&_p]:text-xs [&_p]:leading-relaxed [&_ul]:my-1.5"
        onClick={openChangelogLink}
        dangerouslySetInnerHTML={{ __html: bodyHtml }}
      />
    </section>
  );
}

export function WhatsNewDialog() {
  const open = useUpdater((s) => s.whatsNewOpen);
  const setOpen = useUpdater((s) => s.setWhatsNewOpen);
  const setDisabled = useUpdater((s) => s.setWhatsNewDisabled);
  const markSeen = useUpdater((s) => s.markWhatsNewSeen);
  const [version, setVersion] = useState<string | null>(null);
  const [hide, setHide] = useState(false);

  useEffect(() => {
    let active = true;
    void appVersion()
      .then((current) => {
        if (!active) return;
        setVersion(current);
        if (!isTauri()) return;
        const state = useUpdater.getState();
        if (!state.whatsNewDisabled && state.lastSeenVersion !== current) {
          state.setWhatsNewOpen(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (open) setHide(useUpdater.getState().whatsNewDisabled);
  }, [open ]);

  const entries = useMemo(() => parseChangelog(changelogRaw), []);
  const groups = useMemo(() => groupChangelog(entries), [entries]);
  const current = findChangelogEntry(entries, version);
  const latest = entries[0] ?? null;
  const latestRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      latestRef.current?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, groups]);

  const close = () => {
    if (version) markSeen(version);
    if (hide) setDisabled(true);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PartyPopper className="size-5 text-primary" />
            {version ? `What's new in gitmoire v${version}` : "What's new in gitmoire"}
          </DialogTitle>
          <DialogDescription>
            Release notes for this version, plus everything that came before.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto pr-0.5">
          {groups.map((group) => (
            <section key={group.major} className="flex flex-col gap-1.5">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-foreground">
                <span className="font-mono">v{group.major}.x</span>
                <span className="text-[10px] font-normal text-faint">MAJOR</span>
              </h3>
              <div className="ml-2 flex flex-col gap-2 border-l border-border-subtle pl-3">
                {group.minors.map((minor) => (
                  <div key={minor.minor} className="flex flex-col gap-1.5">
                    <h4 className="flex items-center gap-2 text-[11px] font-semibold text-muted">
                      <span className="font-mono">v{minor.minor}</span>
                      <span className="text-[10px] font-normal uppercase tracking-wide text-faint">
                        minor
                      </span>
                    </h4>
                    <div className="ml-2 flex flex-col gap-1.5 border-l border-dashed border-border-subtle pl-3">
                      {minor.entries.map((entry) => {
                        const badge =
                          entry === latest ? 'latest' : entry === current ? 'current' : undefined;
                        return (
                          <div key={entry.version} ref={badge === 'latest' ? latestRef : undefined}>
                            <EntryCard entry={entry} badge={badge} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
          {entries.length === 0 && (
            <p className="text-xs text-faint">No release notes found yet.</p>
          )}
        </div>
        <DialogFooter className="flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <Checkbox checked={hide} onCheckedChange={(checked) => setHide(checked === true)} />
            Do not show again
          </label>
          <div className="flex-1" />
          <Button size="sm" onClick={close}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
