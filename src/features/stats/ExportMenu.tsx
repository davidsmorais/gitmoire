import { Download } from 'lucide-react';
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@darkmagicstudios/design-system';

interface ExportMenuProps {
  disabled: boolean;
  onPng: () => void;
  onJson: () => void;
  onCsv: () => void;
}

export function ExportMenu({ disabled, onPng, onJson, onCsv }: ExportMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          <Download className="size-3.5" />
          Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onPng}>PNG card</DropdownMenuItem>
        <DropdownMenuItem onSelect={onJson}>Raw numbers as JSON</DropdownMenuItem>
        <DropdownMenuItem onSelect={onCsv}>Raw numbers as CSV</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
