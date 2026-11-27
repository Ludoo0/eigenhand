/** Objektspeicher (MinIO/S3) über `Bun.S3Client`. Hinter einem Interface, damit Tests ohne Docker laufen. */
export interface Storage {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  /** Streamt die Datei (Download). */
  stream(key: string): ReadableStream<Uint8Array>;
  remove(key: string): Promise<void>;
  /** Alle Schlüssel mit Präfix. */
  list(prefix: string): Promise<string[]>;
  /** Presigned GET-URL (kurzlebig). */
  presign(key: string, expiresInSeconds: number): string;
  /** Erreichbarkeit (readyz). */
  ping(): Promise<boolean>;
}

export interface S3Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export function createS3Storage(cfg: S3Config): Storage {
  const client = new Bun.S3Client({
    endpoint: cfg.endpoint,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    bucket: cfg.bucket,
  });
  return {
    async put(key, data, contentType) {
      await client.write(key, data, { type: contentType });
    },
    async get(key) {
      return new Uint8Array(await client.file(key).arrayBuffer());
    },
    stream(key) {
      return client.file(key).stream();
    },
    async remove(key) {
      await client.delete(key);
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const res = await client.list({ prefix, continuationToken: token });
        for (const c of res.contents ?? []) keys.push(c.key);
        token = res.isTruncated ? res.nextContinuationToken : undefined;
      } while (token);
      return keys;
    },
    presign(key, expiresInSeconds) {
      return client.presign(key, { expiresIn: expiresInSeconds, method: "GET" });
    },
    async ping() {
      try {
        await client.list({ maxKeys: 1 });
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** In-Memory-Variante für Unit-Tests. */
export function createMemoryStorage(): Storage & { objects: Map<string, Uint8Array> } {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    async put(key, data) {
      objects.set(key, data);
    },
    async get(key) {
      const v = objects.get(key);
      if (!v) throw new Error(`missing ${key}`);
      return v;
    },
    stream(key) {
      const v = objects.get(key);
      if (!v) throw new Error(`missing ${key}`);
      return new Blob([v as BlobPart]).stream() as ReadableStream<Uint8Array>;
    },
    async remove(key) {
      objects.delete(key);
    },
    async list(prefix) {
      return [...objects.keys()].filter((k) => k.startsWith(prefix));
    },
    presign: (key) => `memory://${key}`,
    ping: async () => true,
  };
}
