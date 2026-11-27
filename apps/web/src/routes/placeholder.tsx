import type { ReactNode } from "react";

interface PlaceholderPageProps {
  name: string;
  title: string;
  children?: ReactNode;
}

/** Gemeinsame Platzhalter-Seite; wird durch echte Screens ersetzt. */
export function PlaceholderPage({ name, title, children }: PlaceholderPageProps) {
  return (
    <section data-testid={`page-${name}`} className="flex flex-col gap-4 p-6">
      <h1 className="text-h1">{title}</h1>
      {children}
    </section>
  );
}
