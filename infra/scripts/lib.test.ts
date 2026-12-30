import { expect, test } from "bun:test";
import { loadCfg, objectsTarName, pgToolArgs, psqlArgs, redactArgs, run } from "./lib.ts";

const PW = "s3cr3t-pw-xyz";
const env = (mode: string) => ({
  DATABASE_URL: `postgres://u:${PW}@db.example:5432/app`,
  BACKUP_MODE: mode,
});

test("pgToolArgs: Passwort nur in env, nicht in cmd (Direktmodus)", () => {
  const c = pgToolArgs(loadCfg(env("direct")), "", "pg_dump", ["app"]);
  expect(c.cmd.join(" ")).not.toContain(PW);
  expect(c.cmd[0]).toBe("pg_dump");
  expect(c.env).toEqual({ PGPASSWORD: PW });
});

test("pgToolArgs: Passwort nur in env, nicht in cmd (Dockermodus)", () => {
  const c = psqlArgs(loadCfg(env("docker")), "abc", "app", ["-c", "select 1"], { stdin: true });
  expect(c.cmd.join(" ")).not.toContain(PW);
  expect(c.cmd).toContain("PGPASSWORD");
  expect(c.cmd.slice(0, 3)).toEqual(["docker", "exec", "-i"]);
  expect(c.env).toEqual({ PGPASSWORD: PW });
});

test("run: Fehlermeldung enthält weder Argument- noch env-Passwort", async () => {
  const script = "console.error('boom ' + process.env.PGPASSWORD); process.exit(1)";
  let msg = "";
  try {
    await run([process.execPath, "-e", script, `DB_PASSWORD=${PW}`], {
      env: { PGPASSWORD: PW },
    });
  } catch (e) {
    msg = (e as Error).message;
  }
  expect(msg).toContain("exited with 1");
  expect(msg).not.toContain(PW);
  expect(msg).toContain("***");
});

test("redactArgs maskiert PASS/SECRET/KEY/TOKEN", () => {
  expect(
    redactArgs(["env", "PGPASSWORD=a", "API_KEY=b", "X_TOKEN=c", "MY_SECRET=d", "A=b"]),
  ).toEqual(["env", "PGPASSWORD=***", "API_KEY=***", "X_TOKEN=***", "MY_SECRET=***", "A=b"]);
});

test("objectsTarName: neues und altes Archiv (ADR-0023)", () => {
  expect(objectsTarName({ "db.dump": 1, "objects.tar": 1 })).toBe("objects.tar");
  expect(objectsTarName({ "db.dump.enc": 1, "objects.tar.enc": 1 })).toBe("objects.tar");
  expect(objectsTarName({ "db.dump.enc": 1, "minio.tar.enc": 1 })).toBe("minio.tar");
  expect(objectsTarName({ "minio.tar": 1 })).toBe("minio.tar");
  expect(() => objectsTarName({ "db.dump": 1 })).toThrow();
});
