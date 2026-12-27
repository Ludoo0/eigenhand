import { createApp } from "./app.ts";
import { createAuth, sessionFromAuth } from "./auth.ts";
import { assertProductionConfig } from "./config-check.ts";
import { createDataCrypto, parseMasterKey } from "./crypto/index.ts";
import { createDb } from "./db/index.ts";
import { adminEmails, env } from "./env.ts";
import { createMailer } from "./mailer.ts";
import { mcpConfigFromEnv } from "./oauth/config.ts";
import { publicConfigFromEnv } from "./public-config.ts";
import { createPgBossQueue } from "./queue.ts";
import { createS3Storage } from "./storage.ts";

// Produktion (NODE_ENV=production): unsichere oder fehlende Konfiguration verhindert den Start.
assertProductionConfig(process.env, { role: "api" });

const db = createDb(env.DATABASE_URL);
const sendMail = createMailer(env);
const auth = createAuth(db, env, sendMail);
const queue = await createPgBossQueue(env.DATABASE_URL, [
  "export",
  "glyphs.build",
  "account.export",
  "profile.purge_samples",
  "worksheet.analyze",
  "worksheet.rectify",
]);

const app = createApp({
  db,
  storage: createS3Storage({
    endpoint: env.S3_ENDPOINT,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
  }),
  queue,
  dataCrypto: createDataCrypto(db, parseMasterKey(env.DATA_MASTER_KEY)),
  getSession: (headers) => sessionFromAuth(auth, headers),
  authHandler: (req) => auth.handler(req),
  sendMail,
  mcp: mcpConfigFromEnv(env),
  config: {
    adminEmails: adminEmails(env),
    metricsToken: env.METRICS_TOKEN,
    rateLimitEnabled: env.RATE_LIMIT_ENABLED,
    trustProxy: env.TRUST_PROXY,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    publicConfig: publicConfigFromEnv(env),
  },
});

// Bun startet den Default-Export automatisch als Server.
export default { port: env.PORT, fetch: app.fetch };
