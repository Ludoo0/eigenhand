import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { tx } from "@/i18n";

/** Instanz-Admin (nur `Me.isAdmin`): die Verwaltung liegt unter /admin. */
export function AdminCard() {
  return (
    <Card data-testid="admin-card">
      <CardHeader>
        <CardTitle className="text-h2">{tx.common.admin}</CardTitle>
        <CardDescription>{tx.account.adminHint}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline" data-testid="admin-open">
          <Link to={"/admin" as "/"}>
            <ShieldCheck aria-hidden="true" />
            {tx.account.adminOpen}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
