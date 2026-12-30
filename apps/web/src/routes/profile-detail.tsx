import type { RenderParams } from "@gng/api-contract";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowLeft, PenLine, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLibraryBuilding } from "@/features/profiles/building";
import { HandednessCard } from "@/features/profiles/HandednessField";
import {
  type CoverageTile,
  coverageForLang,
  coverageTiles,
  isSetOffered,
  percent,
  recordChars,
  setText,
} from "@/features/profiles/paper";
import { RecordSetsCard } from "@/features/profiles/RecordSetsCard";
import { StylePreview } from "@/features/profiles/StylePreview";
import { fmtPercent, tx } from "@/i18n";
import { errorMessage } from "@/lib/api";
import { useDeleteProfile, usePatchProfile, useProfile } from "@/lib/hooks";
import { cn } from "@/lib/utils";

interface SliderDef {
  key: keyof RenderParams;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const SLIDERS: SliderDef[] = [
  {
    key: "neatness",
    label: tx.common.neatness,
    min: 0,
    max: 1,
    step: 0.05,
    format: (v) => fmtPercent(percent(v)),
  },
  {
    key: "sizeScale",
    label: tx.profiles.size,
    min: 0.5,
    max: 2,
    step: 0.05,
    format: (v) => fmtPercent(Math.round(v * 100)),
  },
  { key: "slantDeg", label: tx.common.slant, min: -45, max: 45, step: 1, format: (v) => `${v}°` },
  {
    key: "spacingScale",
    label: tx.common.wordSpacing,
    min: 0.5,
    max: 2,
    step: 0.05,
    format: (v) => fmtPercent(Math.round(v * 100)),
  },
  {
    key: "fatigue",
    label: tx.profiles.fatigue,
    min: 0,
    max: 1,
    step: 0.05,
    format: (v) => fmtPercent(percent(v)),
  },
];

const TILE_STYLE: Record<CoverageTile["status"], string> = {
  missing: "border-danger text-danger",
  partial: "border-warning text-warning",
  complete: "border-success text-success",
};

function StyleSliders({ id, initial }: { id: string; initial: RenderParams }) {
  const patch = usePatchProfile(id);
  const [values, setValues] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const change = (key: keyof RenderParams, v: number) => {
    const next = { ...values, [key]: v };
    setValues(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        patch.mutate(
          { renderParams: { [key]: v } },
          { onError: (e) => toast.error(errorMessage(e)) },
        ),
      500,
    );
  };

  return (
    <div className="flex flex-col gap-4" data-testid="style-sliders">
      {SLIDERS.map((s) => (
        <div key={s.key} className="flex flex-col gap-1">
          <label htmlFor={`slider-${s.key}`} className="flex justify-between text-small">
            <span>{s.label}</span>
            <span className="text-muted tabular-nums">{s.format(values[s.key])}</span>
          </label>
          <input
            id={`slider-${s.key}`}
            data-testid={`style-${s.key}`}
            type="range"
            min={s.min}
            max={s.max}
            step={s.step}
            value={values[s.key]}
            className="h-11 w-full accent-[var(--accent)]"
            onChange={(e) => change(s.key, Number(e.target.value))}
          />
        </div>
      ))}
    </div>
  );
}

export function ProfileDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const building = useLibraryBuilding(id);
  const navigate = useNavigate();
  const profile = useProfile(id);
  const remove = useDeleteProfile();

  const back = (
    <Button variant="ghost" size="icon" asChild aria-label={tx.profiles.backToProfiles}>
      <Link to="/profiles">
        <ArrowLeft aria-hidden="true" />
      </Link>
    </Button>
  );

  if (profile.isPending)
    return (
      <section data-testid="page-profile-detail" className="mx-auto w-full max-w-5xl p-6">
        <CardSkeletons count={2} />
      </section>
    );
  if (profile.isError)
    return (
      <section data-testid="page-profile-detail" className="mx-auto w-full max-w-5xl p-6">
        {back}
        <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
      </section>
    );

  const p = profile.data;
  const coverage = coverageForLang(p.coverage);
  const tiles = coverageTiles(coverage);
  const ratio = percent(coverage.ratio);
  const chars = recordChars(tiles, "basis");

  return (
    <section data-testid="page-profile-detail" className="mx-auto w-full max-w-5xl p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-6">
        <div className="flex items-center gap-3">
          {back}
          <span
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-h2 text-accent"
          >
            {p.displayName.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <h1 className="text-h1" data-testid="profile-name">
              {p.displayName}
            </h1>
            {p.gradeLevel && (
              <p className="text-small text-muted">
                {tx.profiles.grade} {p.gradeLevel}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button asChild data-testid="profile-record">
            <Link to="/profiles/$id/record" params={{ id }} search={chars ? { chars } : {}}>
              <PenLine aria-hidden="true" />
              {p.activeLibraryId ? tx.profiles.addSamples : tx.profiles.recordSamples}
            </Link>
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={tx.profiles.deleteProfile}
            data-testid="profile-delete"
            onClick={() => {
              if (!window.confirm(tx.profiles.deleteConfirm(p.displayName))) return;
              remove.mutate(id, {
                onSuccess: () => void navigate({ to: "/profiles" }),
                onError: (e) => toast.error(errorMessage(e)),
              });
            }}
          >
            <Trash2 className="text-danger" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {building && (
        <p
          role="status"
          data-testid="library-building-banner"
          className="mb-6 rounded-md border border-border bg-accent/10 px-3 py-2 text-small"
        >
          {tx.profiles.building}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <Card data-testid="coverage-card">
          <CardHeader>
            <CardTitle className="text-h2">{tx.profiles.coverage}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div>
              <div className="mb-1 flex justify-between text-small">
                <span>{tx.profiles.capturedChars}</span>
                <span data-testid="coverage-percent" className="tabular-nums">
                  {fmtPercent(ratio)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={ratio}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={tx.profiles.coverageLabel}
                className="h-2 overflow-hidden rounded-full bg-surface-2"
              >
                <div
                  className="h-full bg-success transition-[width]"
                  style={{ width: `${ratio}%` }}
                />
              </div>
            </div>
            <ul className="flex flex-col gap-2" data-testid="coverage-sets">
              {Object.entries(coverage.bySet)
                .filter(([setId]) => isSetOffered(setId, coverage.bySet))
                .map(([setId, c]) => (
                  <li key={setId} data-testid={`coverage-set-${setId}`}>
                    <div className="mb-1 flex justify-between text-small">
                      <span>{setText(setId).title}</span>
                      <span className="tabular-nums text-muted">
                        {c.captured} / {c.required} · {fmtPercent(percent(c.ratio))}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full bg-accent" style={{ width: `${percent(c.ratio)}%` }} />
                    </div>
                  </li>
                ))}
            </ul>
            {tx.profiles.optionalGerman && (
              <p className="text-small text-muted">{tx.profiles.optionalGerman}</p>
            )}
            {tiles.length === 0 && p.activeLibraryId ? (
              <p className="text-success" data-testid="coverage-complete">
                {tx.profiles.coverageComplete}
              </p>
            ) : tiles.length === 0 ? (
              <EmptyState
                testId="coverage-empty"
                title={tx.profiles.noSamples}
                description={tx.profiles.noSamplesText}
              />
            ) : (
              <ul className="flex flex-wrap gap-2" data-testid="coverage-grid">
                {tiles.map((t) => (
                  <li key={`${t.status}-${t.key}`}>
                    <Link
                      to="/profiles/$id/record"
                      params={{ id }}
                      search={{ chars: t.key, ...(t.set && { set: t.set }) }}
                      data-testid={`coverage-tile-${t.key}`}
                      title={
                        t.status === "missing"
                          ? tx.profiles.missingWriteNow
                          : tx.profiles.variantsOf(t.variants, t.wanted)
                      }
                      className={cn(
                        "flex size-11 items-center justify-center rounded-md border-2 bg-surface text-body font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        TILE_STYLE[t.status],
                      )}
                    >
                      {t.key}
                      <span className="sr-only">
                        {t.status === "missing" ? tx.profiles.missing : tx.profiles.tooFewVariants}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card data-testid="style-card">
          <CardHeader>
            <CardTitle className="text-h2">{tx.profiles.style}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <StylePreview profileId={id} />
            <StyleSliders id={id} initial={p.renderParams} />
          </CardContent>
        </Card>
        <RecordSetsCard profileId={id} bySet={p.coverage.bySet} />
      </div>
      <HandednessCard id={id} value={p.handedness} />
    </section>
  );
}
