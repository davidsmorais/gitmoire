import { RotateCcw, SlidersHorizontal } from 'lucide-react';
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
import { SIDEBAR_SECTIONS } from './sidebarLayout';

export function AgentsSidebarViewMenu() {
  const hiddenSections = useAgents((s) => s.hiddenSections);
  const setSectionHidden = useAgents((s) => s.setSectionHidden);
  const resetSectionHeights = useAgents((s) => s.resetSectionHeights);
  const resetHiddenSections = useAgents((s) => s.resetHiddenSections);

  return (
    <DropdownMenu>
      <Hint label="Show or hide sidebar sections">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="size-8 shrink-0" aria-label="Sidebar sections">
            <SlidersHorizontal className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end" side="top">
        <DropdownMenuLabel>Sidebar sections</DropdownMenuLabel>
        {SIDEBAR_SECTIONS.map((section) => (
          <DropdownMenuCheckboxItem
            key={section.id}
            checked={!hiddenSections.includes(section.id)}
            onCheckedChange={(checked) => setSectionHidden(section.id, !checked)}
            onSelect={(e) => e.preventDefault()}
          >
            {section.title}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={resetHiddenSections}>
          <RotateCcw />
          <span>Reset to defaults</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={resetSectionHeights}>Reset section sizes</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
