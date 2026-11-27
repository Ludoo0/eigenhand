import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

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
          <DialogTitle>Dieses Dokument wurde woanders geändert</DialogTitle>
          <DialogDescription>
            Du kannst die neue Version laden oder deine Version behalten. Dann wird die andere
            Änderung überschrieben.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onReload}>
            Neu laden
          </Button>
          <Button disabled={busy} onClick={onOverwrite}>
            Meine Version behalten (überschreiben)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
