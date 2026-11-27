import type { Db } from "./db/index.ts";
import type { JobQueue } from "./queue.ts";
import type { Storage } from "./storage.ts";

export interface SessionUser {
  userId: string;
  email: string;
  name: string;
}

/** Alles, was Routen von außen brauchen. Tests setzen Fakes (Session, Queue, Storage). */
export interface Deps {
  db: Db;
  storage: Storage;
  queue: JobQueue;
  /** Liefert den angemeldeten Nutzer zu den Request-Headern (Cookie) oder null. */
  getSession(headers: Headers): Promise<SessionUser | null>;
  /** Handler für `/api/auth/*` (better-auth). */
  authHandler?: (req: Request) => Promise<Response>;
  sendMail(to: string, subject: string, text: string): Promise<void>;
}

export interface AuthCtx {
  userId: string;
  email: string;
  name: string;
  accountId: string;
  role: "owner" | "member";
}
