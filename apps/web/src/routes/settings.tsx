import { paths } from "@gng/api-contract";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { PageHeader, Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AccountSections } from "@/features/account/AccountSections";
import { tx } from "@/i18n";
import { api, errorMessage } from "@/lib/api";
import { qk, useMe, usePatchMe } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { type Theme, useUiStore } from "@/stores/ui";

const THEMES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: tx.settings.light, icon: Sun },
  { value: "dark", label: tx.settings.dark, icon: Moon },
];

export function SettingsPage() {
  const me = useMe();
  const patchMe = usePatchMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);

  const chooseTheme = (value: Theme) => {
    setTheme(value);
    // Auf dem Server merken; schlägt das fehl, gilt die lokale Einstellung weiter.
    patchMe.mutate({ theme: value });
  };

  const signOut = async () => {
    try {
      await api(paths.auth.signOut, { method: "POST", body: {} });
      qc.setQueryData(qk.me, null);
      qc.clear();
      await navigate({ to: "/login" });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <section data-testid="page-settings" className="mx-auto w-full max-w-3xl p-6">
      <PageHeader title={tx.common.settings} />
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-h2">{tx.settings.account}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            {me.data ? (
              <p data-testid="settings-email">{me.data.email}</p>
            ) : (
              <Skeleton className="h-6 w-48" />
            )}
            <Button variant="outline" onClick={() => void signOut()} data-testid="sign-out">
              <LogOut aria-hidden="true" />
              {tx.common.signOut}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-h2">{tx.settings.appearance}</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              role="radiogroup"
              aria-label={tx.settings.appearance}
              className="flex flex-wrap gap-2"
              data-testid="theme-switch"
            >
              {THEMES.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={theme === value}
                  data-testid={`theme-${value}`}
                  onClick={() => chooseTheme(value)}
                  className={cn(
                    "flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
                    theme === value && "border-accent text-accent",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-h2">{tx.common.language}</CardTitle>
          </CardHeader>
          <CardContent>
            <LanguageSwitch />
          </CardContent>
        </Card>

        {me.data && <AccountSections isAdmin={me.data.isAdmin} />}
      </div>
    </section>
  );
}
