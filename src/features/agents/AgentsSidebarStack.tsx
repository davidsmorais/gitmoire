import { useRef, useState, type CSSProperties, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, PanelLeft, PanelRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from '@darkmagicstudios/design-system';
import { SidebarEmpty, SidebarSection, sectionDropPlacement, type SidebarDropPlacement } from '@/components/SidebarSection';
import { useAgents } from './store';
import {
  isSectionOpen,
  oppositeSide,
  resizeAdjacent,
  sectionMeta,
  sectionSide,
  sectionWeight,
  sectionsForSide,
  type AgentsInventorySection,
  type SidebarSide,
} from './sidebarLayout';

export const AGENTS_SECTION_DRAG_TYPE = 'text/gitmoire-agents-section';

export interface AgentsSidebarStackItem {
  id: AgentsInventorySection;
  icon: ReactNode;
  count?: number;
  action?: ReactNode;
  body: ReactNode;
}

export function AgentsSidebarStack({ items, side = 'left' }: { items: AgentsSidebarStackItem[]; side?: SidebarSide }) {
  const inventorySections = useAgents((s) => s.inventorySections);
  const sectionHeights = useAgents((s) => s.sectionHeights);
  const hiddenSections = useAgents((s) => s.hiddenSections);
  const sectionSides = useAgents((s) => s.sectionSides);
  const setInventorySection = useAgents((s) => s.setInventorySection);
  const setSectionHeights = useAgents((s) => s.setSectionHeights);
  const resetSectionHeights = useAgents((s) => s.resetSectionHeights);
  const resetHiddenSections = useAgents((s) => s.resetHiddenSections);
  const setSectionHidden = useAgents((s) => s.setSectionHidden);
  const setSectionSide = useAgents((s) => s.setSectionSide);
  const sectionOrder = useAgents((s) => s.sectionOrder);
  const reorderSection = useAgents((s) => s.reorderSection);
  const dropSectionOnSide = useAgents((s) => s.dropSectionOnSide);
  const [sectionMenu, setSectionMenu] = useState<{ x: number; y: number; id: AgentsInventorySection } | null>(null);
  const [dropSide, setDropSide] = useState<SidebarSide | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: AgentsInventorySection; placement: SidebarDropPlacement } | null>(null);
  const [draggingId, setDraggingId] = useState<AgentsInventorySection | null>(null);
  const nodes = useRef(new Map<AgentsInventorySection, HTMLDivElement>());

  const byId = new Map(items.map((item) => [item.id, item]));
  const visible = sectionsForSide(side, hiddenSections, sectionSides, sectionOrder).filter((meta) => byId.has(meta.id));
  const openMetas = visible.filter((meta) => isSectionOpen(inventorySections, meta.id));
  const isDropTarget = dropSide === side;
  const otherSideLabel = oppositeSide(side) === 'right' ? 'right sidebar' : 'left sidebar';
  const menuSide = sectionMenu ? sectionSide(sectionSides, sectionMenu.id) : side;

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

  const onSectionDragStart = (id: AgentsInventorySection) => (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(AGENTS_SECTION_DRAG_TYPE, id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    setDraggingId(id);
  };

  const onSideDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes(AGENTS_SECTION_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropSide(side);
  };

  const onSideDrop = (e: DragEvent<HTMLDivElement>) => {
    const id = e.dataTransfer.getData(AGENTS_SECTION_DRAG_TYPE) || e.dataTransfer.getData('text/plain');
    setDropSide(null);
    setDropTarget(null);
    setDraggingId(null);
    if (!id) return;
    e.preventDefault();
    dropSectionOnSide(id as AgentsInventorySection, side);
  };

  const onSectionDragOver = (targetId: AgentsInventorySection) => (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes(AGENTS_SECTION_DRAG_TYPE) || draggingId === targetId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const placement = sectionDropPlacement(e.currentTarget, e.clientY);
    setDropTarget((cur) => (cur?.id === targetId && cur.placement === placement ? cur : { id: targetId, placement }));
    setDropSide(side);
  };

  const onSectionDragLeave = (targetId: AgentsInventorySection) => (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDropTarget((cur) => (cur?.id === targetId ? null : cur));
    }
  };

  const onSectionDrop = (targetId: AgentsInventorySection) => (e: DragEvent<HTMLDivElement>) => {
    const id = e.dataTransfer.getData(AGENTS_SECTION_DRAG_TYPE);
    const placement = sectionDropPlacement(e.currentTarget, e.clientY);
    setDropTarget(null);
    setDropSide(null);
    setDraggingId(null);
    if (!id || id === targetId) return;
    e.preventDefault();
    e.stopPropagation();
    reorderSection(id as AgentsInventorySection, targetId, placement);
  };

  const clearDragState = () => {
    setDraggingId(null);
    setDropSide(null);
    setDropTarget(null);
  };

  const openSection = (record: Partial<Record<AgentsInventorySection, boolean>>, id: AgentsInventorySection) =>
    isSectionOpen(record, id);

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-x-hidden transition-colors',
        visible.length === 0 ? 'overflow-y-auto' : 'overflow-y-auto',
        isDropTarget && draggingId && 'bg-primary/5 ring-1 ring-inset ring-primary/60',
      )}
      onDragOver={onSideDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropSide(null);
      }}
      onDrop={onSideDrop}
    >
      {visible.length === 0 && side === 'left' && (
        <SidebarEmpty
          icon={<SlidersHorizontal />}
          title="No sections on the left"
          description="Drag a section here from the right sidebar, right-click one to move it, or restore a hidden section."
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
      {visible.length === 0 && side === 'right' && (
        <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
          <PanelRight className="size-5 text-faint" />
          <p className="text-[11px] leading-relaxed text-faint">
            Drop a section here, or right-click a section on the left and choose Move to right sidebar.
          </p>
        </div>
      )}
      {visible.map((meta, i) => {
        const item = byId.get(meta.id);
        if (!item) return null;
        const open = openSection(inventorySections, meta.id);
        const next = visible[i + 1];
        const nextOpen = next ? openSection(inventorySections, next.id) : false;
        const style: CSSProperties | undefined = open
          ? { flex: `${sectionWeight(meta, sectionHeights)} 1 0px`, minHeight: meta.minHeight }
          : undefined;
        return (
          <div key={meta.id} className={cn('flex min-h-0 flex-col', open ? 'overflow-hidden' : 'shrink-0')} style={style} ref={(el) => {
            if (el) nodes.current.set(meta.id, el);
            else nodes.current.delete(meta.id);
          }}>
            <SidebarSection
              className="h-full"
              icon={item.icon}
              title={meta.title}
              count={item.count}
              open={open}
              onToggle={() => setInventorySection(meta.id, !open)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSectionMenu({ x: e.clientX, y: e.clientY, id: meta.id });
              }}
              onDragStart={onSectionDragStart(meta.id)}
              onDragEnd={clearDragState}
              onDragOver={onSectionDragOver(meta.id)}
              onDragLeave={onSectionDragLeave(meta.id)}
              onDrop={onSectionDrop(meta.id)}
              dropPlacement={dropTarget?.id === meta.id ? dropTarget.placement : null}
              dragLabel={`Drag ${meta.title} to reorder or move to the ${otherSideLabel}`}
              action={item.action}
            >
              {item.body}
            </SidebarSection>
            {open && next && nextOpen && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label={`Resize ${meta.title} and ${next.title}`}
                title="Drag to resize · double-click to reset"
                className="group relative z-10 my-px flex h-1.5 shrink-0 cursor-row-resize touch-none items-center justify-center"
                onPointerDown={(e) => startDrag(meta.id, next.id, e)}
                onDoubleClick={resetSectionHeights}
              >
                <span className="h-px w-full bg-border-subtle transition-colors group-hover:bg-primary/60 group-active:bg-primary" />
                <span className="pointer-events-none absolute flex items-center gap-[2px] rounded-full border border-border-subtle bg-surface px-1.5 py-0.5 opacity-0 shadow-soft transition-opacity group-hover:opacity-100 group-active:opacity-100">
                  <span className="size-0.5 rounded-full bg-faint" />
                  <span className="size-0.5 rounded-full bg-faint" />
                  <span className="size-0.5 rounded-full bg-faint" />
                </span>
              </div>
            )}
          </div>
        );
      })}
      {sectionMenu && (
        <DropdownMenu open onOpenChange={(open) => !open && setSectionMenu(null)}>
          <DropdownMenuTrigger asChild>
            <span style={{ position: 'fixed', left: sectionMenu.x, top: sectionMenu.y }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="max-w-64 truncate">
              {sectionMeta(sectionMenu.id).title}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => {
                setSectionSide(sectionMenu.id, oppositeSide(menuSide));
                setSectionMenu(null);
              }}
            >
              {oppositeSide(menuSide) === 'right' ? <PanelRight /> : <PanelLeft />}
              <span>Move to {oppositeSide(menuSide)} sidebar</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={visible.findIndex((m) => m.id === sectionMenu.id) <= 0}
              onClick={() => {
                const idx = visible.findIndex((m) => m.id === sectionMenu.id);
                if (idx > 0) reorderSection(sectionMenu.id, visible[idx - 1].id, 'before');
                setSectionMenu(null);
              }}
            >
              <ArrowUp />
              <span>Move up</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={
                visible.findIndex((m) => m.id === sectionMenu.id) < 0 ||
                visible.findIndex((m) => m.id === sectionMenu.id) >= visible.length - 1
              }
              onClick={() => {
                const idx = visible.findIndex((m) => m.id === sectionMenu.id);
                if (idx >= 0 && idx < visible.length - 1) reorderSection(sectionMenu.id, visible[idx + 1].id, 'after');
                setSectionMenu(null);
              }}
            >
              <ArrowDown />
              <span>Move down</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setInventorySection(sectionMenu.id, !openSection(inventorySections, sectionMenu.id));
                setSectionMenu(null);
              }}
            >
              <span>{openSection(inventorySections, sectionMenu.id) ? 'Collapse section' : 'Expand section'}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                setSectionHidden(sectionMenu.id, true);
                setSectionMenu(null);
              }}
            >
              <span>Hide section</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
