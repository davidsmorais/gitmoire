import { Fragment } from 'react';
import { Kbd, Separator } from '@darkmagicstudios/design-system';
import { GROUP_ORDER, bindingCaps, type KeyBinding } from '@/shared/keymap';

/** Key reference grouped like the registry; shared by Settings and the `?` overlay. */
export function KeymapList({ bindings }: { bindings: readonly KeyBinding[] }) {
  const groups = GROUP_ORDER.map((group) => ({
    group,
    rows: bindings.filter((b) => b.group === group),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-4">
      {groups.map(({ group, rows }) => (
        <section key={group} aria-label={group}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{group}</h3>
          {rows.map((b, index) => (
            <div key={b.id}>
              {index > 0 && <Separator />}
              <div className="flex items-center justify-between gap-4 py-2">
                <span className="text-sm">{b.label}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {bindingCaps(b).map((caps, alt) => (
                    <Fragment key={alt}>
                      {alt > 0 && <span className="text-xs text-faint">/</span>}
                      {caps.map((cap, i) => (
                        <Kbd key={i}>{cap}</Kbd>
                      ))}
                    </Fragment>
                  ))}
                </span>
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
