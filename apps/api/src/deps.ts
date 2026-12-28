import type { PublicConfig } from "@gng/api-contract";
import type { DataCrypto } from "./crypto/index.ts";
import type { Db } from "./db/index.ts";
import type { McpConfig } from "./oauth/config.ts";
import type { JobQueue } from "./queue.ts";
import type { Storage } from "./storage.ts";

export interface SessionUser {
  userId: string;
  email: string;
  name: string;
  /** better-auth-Session-ID (für /me/sessions). */
  sessionId?: string;
  /** Zeitpunkt der Anmeldung (Session-Erstellung); Grundlage der frischen Authentifizierung. */
  authenticatedAt?: Date;
  /** Per Einmal-Code angemeldet: zählt nie als frische Authentifizierung (ADR-0021). */
  viaLoginCode?: boolean;
}

/** Laufzeit-Konfiguration der Middleware; Tests setzen nur, was sie brauchen. */
export interface AppConfig {
  adminEmails: string[];
  /** Leer = /metrics deaktiviert. */
  metricsToken: string;
  rateLimitEnabled: boolean;
  trustProxy: boolean;
  /** Proxys vor der API (siehe TRUST_PROXY_HOPS); Standard 1. */
  trustProxyHops?: number;
  /** Öffentliche Konfiguration (`GET /public/config`); Standard: Demo aus, keine Links. */
  publicConfig?: PublicConfig;
}

export const DEFAULT_CONFIG: AppConfig = {
  adminEmails: [],
  metricsToken: "",
  rateLimitEnabled: true,
  trustProxy: true,
};

/** Alles, was Routen von außen brauchen. Tests setzen Fakes (Session, Queue, Storage). */
export interface Deps {
  db: Db;
  storage: Storage;
  /** Verschlüsselung der Handschrift (ADR-0017). */
  dataCrypto: DataCrypto;
  queue: JobQueue;
  /** Liefert den angemeldeten Nutzer zu den Request-Headern (Cookie) oder null. */
  getSession(headers: Headers): Promise<SessionUser | null>;
  /** Handler für `/api/auth/*` (better-auth). */
  authHandler?: (req: Request) => Promise<Response>;
  sendMail(to: string, subject: string, text: string, html?: string): Promise<void>;
  config?: Partial<AppConfig>;
  /** MCP-Server mit OAuth (ADR-0026); ohne Angabe gibt es die Endpunkte nicht (404). */
  mcp?: McpConfig;
}

export interface AuthCtx {
  userId: string;
  email: string;
  name: string;
  accountId: string;
  sessionId?: string;
  authenticatedAt?: Date;
  viaLoginCode?: boolean;
}
