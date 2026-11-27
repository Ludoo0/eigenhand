import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Instanz-Admin (nur `Me.isAdmin`): die Verwaltung liegt unter /admin. */
export function AdminCard() {
  return (
    <Card data-testid="admin-card">
      <CardHeader>
        <CardTitle className="text-h2">Verwaltung</CardTitle>
        <CardDescription>
          Nur für dich als Betreiber: Konten, Nutzer und Einladungen verwalten.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline" data-testid="admin-open">
          <Link to={"/admin" as "/"}>
            <ShieldCheck aria-hidden="true" />
            Verwaltung öffnen
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
