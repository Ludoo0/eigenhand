import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { tx } from "@/i18n";

interface Props {
  open: boolean;
  busy: boolean;
  onReload: () => void;
  onOverwrite: () => void;
}

export function ConflictDialog({ open, busy, onReload, onOverwrite }: Props) {
  return (
    <Dialog open={open}>
      <DialogContent
        data-testid="conflict-dialog"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{tx.editor.conflictTitle}</DialogTitle>
          <DialogDescription>{tx.editor.conflictText}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onReload}>
            {tx.editor.reload}
          </Button>
          <Button disabled={busy} onClick={onOverwrite}>
            {tx.editor.keepMine}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
