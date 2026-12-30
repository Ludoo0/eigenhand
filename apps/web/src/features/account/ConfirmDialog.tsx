import type { ReactNode } from "react";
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
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  testId: string;
  onConfirm: () => void;
  children?: ReactNode;
}

/** Bestätigungsdialog (statt window.confirm, tastatur- und iPad-tauglich). */
export function ConfirmDialog(p: Props) {
  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent data-testid={p.testId}>
        <DialogHeader>
          <DialogTitle>{p.title}</DialogTitle>
          <DialogDescription>{p.description}</DialogDescription>
        </DialogHeader>
        {p.children}
        <DialogFooter>
          <Button variant="outline" onClick={() => p.onOpenChange(false)}>
            {tx.common.cancel}
          </Button>
          <Button
            variant={p.destructive ? "destructive" : "default"}
            disabled={p.busy}
            onClick={p.onConfirm}
            data-testid={`${p.testId}-confirm`}
          >
            {p.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
