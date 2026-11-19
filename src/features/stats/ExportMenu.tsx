import { Share2 } from 'lucide-react';
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@darkmagicstudios/design-system';

interface ExportMenuProps {
  disabled: boolean;
  onShare: () => void;
  onJson: () => void;
  onCsv: () => void;
}

export function ExportMenu({ disabled, onShare, onJson, onCsv }: ExportMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          <Share2 className="size-3.5" />
          Share
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onShare}>Share card…</DropdownMenuItem>
        <DropdownMenuItem onSelect={onJson}>Raw numbers as JSON</DropdownMenuItem>
        <DropdownMenuItem onSelect={onCsv}>Raw numbers as CSV</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
