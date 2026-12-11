import { PanelLeft, PanelRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
} from '@darkmagicstudios/design-system';
import { useAgents } from './store';
import { oppositeSide, orderedSectionIds, sectionMeta, sectionSide } from './sidebarLayout';

export function AgentsSidebarViewMenu() {
  const hiddenSections = useAgents((s) => s.hiddenSections);
  const setSectionHidden = useAgents((s) => s.setSectionHidden);
  const resetSectionHeights = useAgents((s) => s.resetSectionHeights);
  const resetHiddenSections = useAgents((s) => s.resetHiddenSections);
  const rightSidebarOpen = useAgents((s) => s.rightSidebarOpen);
  const setRightSidebarOpen = useAgents((s) => s.setRightSidebarOpen);
  const sectionSides = useAgents((s) => s.sectionSides);
  const setSectionSide = useAgents((s) => s.setSectionSide);
  const resetSectionSides = useAgents((s) => s.resetSectionSides);
  const sectionOrder = useAgents((s) => s.sectionOrder);
  const resetSectionOrder = useAgents((s) => s.resetSectionOrder);
  const resetGitSectionHeights = useAgents((s) => s.resetGitSectionHeights);

  return (
    <DropdownMenu>
      <Hint label="Show or hide sidebar sections">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="size-8 shrink-0" aria-label="Sidebar sections">
            <SlidersHorizontal className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end" side="top" className="max-h-[80vh] w-64 overflow-y-auto">
        <DropdownMenuLabel>Sidebar sections</DropdownMenuLabel>
        <DropdownMenuCheckboxItem
          checked={rightSidebarOpen}
          onCheckedChange={(checked) => setRightSidebarOpen(checked)}
          onSelect={(e) => e.preventDefault()}
        >
          <span className="flex items-center gap-1.5">
            {rightSidebarOpen ? <PanelRight className="size-3.5" /> : <PanelRight className="size-3.5 opacity-50" />}
            Show right sidebar
          </span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {orderedSectionIds(sectionOrder).map((id) => {
          const section = sectionMeta(id);
          const side = sectionSide(sectionSides, section.id);
          const hidden = hiddenSections.includes(section.id);
          return (
            <div key={section.id} className="flex items-center">
              <DropdownMenuCheckboxItem
                className="min-w-0 flex-1"
                checked={!hidden}
                onCheckedChange={(checked) => setSectionHidden(section.id, !checked)}
                onSelect={(e) => e.preventDefault()}
              >
                <span className="min-w-0 truncate">
                  {section.title}
                  <span className="ml-1.5 text-[10px] text-faint">
                    {hidden ? 'hidden' : side}
                  </span>
                </span>
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem
                className="shrink-0 px-1.5"
                aria-label={`Move ${section.title} to the ${oppositeSide(side)} sidebar`}
                title={`Move to ${oppositeSide(side)} sidebar`}
                onClick={() => setSectionSide(section.id, oppositeSide(side))}
              >
                {oppositeSide(side) === 'right' ? <PanelRight className="size-3.5" /> : <PanelLeft className="size-3.5" />}
              </DropdownMenuItem>
            </div>
          );
        })}
        <p className="px-2 py-1.5 text-[10px] leading-relaxed text-faint">
          Drag a section by its grip to reorder it or move it across sidebars, or right-click its header.
        </p>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            resetHiddenSections();
            resetSectionSides();
            resetSectionOrder();
          }}
        >
          <RotateCcw />
          <span>Reset to defaults</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={resetSectionHeights}>Reset section sizes</DropdownMenuItem>
        <DropdownMenuItem onClick={resetGitSectionHeights}>Reset Git section sizes</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
