import { lookup } from "node:dns/promises";
import { connect } from "node:net";

export interface IsolationProbes {
  /** Löst einen öffentlichen Namen auf; true = Auflösung gelang. */
  dns(): Promise<boolean>;
  /** TCP-Connect zu einer öffentlichen IP; true = Verbindung gelang. */
  tcp(host: string, port: number): Promise<boolean>;
}

export const PUBLIC_TCP_TARGETS: [string, number][] = [
  ["1.1.1.1", 443],
  ["9.9.9.9", 443],
];
const TIMEOUT_MS = 3000;

export const defaultProbes: IsolationProbes = {
  dns: () =>
    Promise.race([
      lookup("example.com").then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((r) => setTimeout(() => r(false), TIMEOUT_MS)),
    ]),
  tcp: (host, port) =>
    new Promise<boolean>((resolve) => {
      const s = connect({ host, port, timeout: TIMEOUT_MS });
      const done = (ok: boolean) => {
        s.destroy();
        resolve(ok);
      };
      s.once("connect", () => done(true));
      s.once("timeout", () => done(false));
      s.once("error", () => done(false));
    }),
};

export const ISOLATION_ERROR =
  "The sandbox can reach the internet – attach the container only to the internal network `sandbox`; turn off Isolated Deployments in Dokploy";

/** Standard: an in Produktion, wenn der Worker nur Worksheet-Queues bedient; explizites `false` schaltet ab. */
export function requireIsolation(
  source: Record<string, string | undefined>,
  allowedQueues: string[],
): boolean {
  const v = source.SANDBOX_REQUIRE_ISOLATION?.trim().toLowerCase();
  if (v) return !["false", "0", "no", "off"].includes(v);
  return (
    source.NODE_ENV === "production" &&
    allowedQueues.length > 0 &&
    allowedQueues.every((q) => q === "worksheet" || q.startsWith("worksheet."))
  );
}

/** Wirft, wenn ein öffentliches Ziel erreichbar ist. Interne Ziele (Postgres, MinIO) werden nicht geprüft. */
export async function assertIsolated(probes: IsolationProbes = defaultProbes): Promise<void> {
  const results = await Promise.all([
    probes.dns(),
    ...PUBLIC_TCP_TARGETS.map(([h, p]) => probes.tcp(h, p)),
  ]);
  if (results.some(Boolean)) throw new Error(ISOLATION_ERROR);
}
