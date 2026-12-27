import { appOrigins, type Env } from "../env.ts";

/** Adressen und Schlüssel des MCP-Servers und seines OAuth-Servers (ADR-0026). */
export interface McpConfig {
  /** Öffentliche Basis-URL der App, zugleich OAuth-Issuer. */
  appUrl: URL;
  /** Signiert Client-IDs und Zugriffsanfragen. */
  secret: string;
}

export const mcpUrl = (cfg: McpConfig): URL => new URL("/mcp", cfg.appUrl);

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Erster Eintrag aus `APP_ORIGIN`. Ohne HTTPS (außer lokal) gibt es keinen MCP-Server: Tokens im Klartext. */
export function mcpConfigFromEnv(
  e: Pick<Env, "APP_ORIGIN" | "BETTER_AUTH_SECRET">,
): McpConfig | undefined {
  const origin = appOrigins(e)[0];
  if (!origin || !URL.canParse(origin)) return undefined;
  const appUrl = new URL("/", origin);
  if (appUrl.protocol !== "https:" && !LOCAL_HOSTS.has(appUrl.hostname)) {
    console.warn(
      JSON.stringify({ level: "warn", msg: "mcp disabled: APP_ORIGIN needs https", origin }),
    );
    return undefined;
  }
  return { appUrl, secret: e.BETTER_AUTH_SECRET };
}
