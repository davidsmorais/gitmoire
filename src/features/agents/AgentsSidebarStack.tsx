import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Button, cn } from '@darkmagicstudios/design-system';
import { AgentsSidebarEmpty } from './AgentsSidebarEmpty';
import { useAgents } from './store';
import { AgentsSidebarSection } from './AgentsSidebarSection';
import {
  isSectionOpen,
  resizeAdjacent,
  sectionMeta,
  sectionWeight,
  visibleSections,
  type AgentsInventorySection,
} from './sidebarLayout';

export interface AgentsSidebarStackItem {
  id: AgentsInventorySection;
  icon: ReactNode;
  count?: number;
  action?: ReactNode;
  body: ReactNode;
}

export function AgentsSidebarStack({ items }: { items: AgentsSidebarStackItem[] }) {
  const inventorySections = useAgents((s) => s.inventorySections);
  const sectionHeights = useAgents((s) => s.sectionHeights);
  const hiddenSections = useAgents((s) => s.hiddenSections);
  const setInventorySection = useAgents((s) => s.setInventorySection);
  const setSectionHeights = useAgents((s) => s.setSectionHeights);
  const resetSectionHeights = useAgents((s) => s.resetSectionHeights);
  const resetHiddenSections = useAgents((s) => s.resetHiddenSections);
  const nodes = useRef(new Map<AgentsInventorySection, HTMLDivElement>());

  const byId = new Map(items.map((item) => [item.id, item]));
  const visible = visibleSections(hiddenSections).filter((meta) => byId.has(meta.id));
  const openMetas = visible.filter((meta) => isSectionOpen(inventorySections, meta.id));

  const startDrag = (upperId: AgentsInventorySection, lowerId: AgentsInventorySection, e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const ids = openMetas.map((m) => m.id);
    const sizes = ids.map((id) => nodes.current.get(id)?.getBoundingClientRect().height ?? sectionWeight(sectionMeta(id), sectionHeights));
    const mins = openMetas.map((m) => m.minHeight);
    const index = ids.indexOf(upperId);
    if (index < 0 || ids[index + 1] !== lowerId) return;

    const onMove = (ev: globalThis.PointerEvent) => {
      const next = resizeAdjacent(sizes, index, ev.clientY - startY, mins);
      setSectionHeights(Object.fromEntries(ids.map((id, i) => [id, next[i]])));
    };
    const onEnd = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onEnd);
      target.removeEventListener('pointercancel', onEnd);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onEnd);
    target.addEventListener('pointercancel', onEnd);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">
      {visible.length === 0 && (
        <AgentsSidebarEmpty
          icon={<SlidersHorizontal />}
          title="All sidebar sections are hidden"
          description="Customize or restore sidebar sections to display repositories, agents, or git."
          action={
            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={resetHiddenSections}
            >
              <RotateCcw className="size-3.5" /> Show all sections
            </Button>
          }
        />
      )}
      {visible.map((meta, i) => {
        const item = byId.get(meta.id);
        if (!item) return null;
        const open = isSectionOpen(inventorySections, meta.id);
        const next = visible[i + 1];
        const nextOpen = next ? isSectionOpen(inventorySections, next.id) : false;
        const style: CSSProperties | undefined = open
          ? { flex: `${sectionWeight(meta, sectionHeights)} 1 0px`, minHeight: meta.minHeight }
          : undefined;
        return (
          <div key={meta.id} className={cn('flex min-h-0 flex-col', open ? 'overflow-hidden' : 'shrink-0')} style={style} ref={(el) => {
            if (el) nodes.current.set(meta.id, el);
            else nodes.current.delete(meta.id);
          }}>
            <AgentsSidebarSection
              className="h-full"
              icon={item.icon}
              title={meta.title}
              count={item.count}
              open={open}
              onToggle={() => setInventorySection(meta.id, !open)}
              action={item.action}
            >
              {item.body}
            </AgentsSidebarSection>
            {open && next && nextOpen && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label={`Resize ${meta.title} and ${next.title}`}
                title="Drag to resize · double-click to reset"
                className="group relative z-10 -mb-px h-0 shrink-0 cursor-row-resize touch-none"
                onPointerDown={(e) => startDrag(meta.id, next.id, e)}
                onDoubleClick={resetSectionHeights}
              >
                <span className="absolute inset-x-0 -top-1 h-2 transition-colors group-hover:bg-primary/30 group-active:bg-primary/50" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
