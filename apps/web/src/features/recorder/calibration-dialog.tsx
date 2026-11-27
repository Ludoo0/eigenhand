import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { barFromMmPerPx, CARD_MM, isValidMmPerPx, mmPerPxFromBar } from "./calibration.ts";

const MIN_BAR = 200;
const MAX_BAR = 1100;

export function CalibrationDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Startwert in mm pro CSS-Pixel */
  initialMmPerPx: number;
  onSave: (mmPerCssPx: number) => void;
}) {
  const [bar, setBar] = useState(() => Math.round(barFromMmPerPx(props.initialMmPerPx)));

  useEffect(() => {
    if (props.open) setBar(Math.round(barFromMmPerPx(props.initialMmPerPx)));
  }, [props.open, props.initialMmPerPx]);

  const valid = isValidMmPerPx(mmPerPxFromBar(bar));

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent data-testid="recorder-calibration-dialog" className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Einmalig kalibrieren</DialogTitle>
          <DialogDescription>
            Damit deine Schrift später in echter Größe ankommt, brauche ich die Bildschirmgröße.
            Lege eine Scheckkarte (lange Seite, {CARD_MM.toString().replace(".", ",")} mm) an den
            Balken und stelle ihn so ein, dass er genauso lang ist wie die Karte.
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-x-auto py-2">
          <div
            role="img"
            aria-label="Balken zum Anlegen der Scheckkarte"
            className="h-6 rounded-md bg-accent"
            style={{ width: bar }}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_8rem] sm:items-center">
          <input
            type="range"
            min={MIN_BAR}
            max={MAX_BAR}
            step={1}
            value={bar}
            onChange={(e) => setBar(Number(e.target.value))}
            aria-label="Länge des Balkens"
            className="h-11 w-full accent-accent focus-visible:outline-2 focus-visible:outline-ring"
          />
          <Input
            type="number"
            inputMode="numeric"
            min={MIN_BAR}
            max={MAX_BAR}
            value={bar}
            onChange={(e) => setBar(Number(e.target.value))}
            aria-label="Länge des Balkens in Punkten"
          />
        </div>

        <DialogFooter>
          <Button
            data-testid="recorder-calibration-save"
            disabled={!valid}
            onClick={() => {
              props.onSave(mmPerPxFromBar(bar));
              props.onOpenChange(false);
            }}
          >
            Speichern
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
