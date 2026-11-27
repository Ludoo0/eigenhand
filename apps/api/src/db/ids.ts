/**
 * UUIDv7 (RFC 9562) ohne Abhängigkeit: 48 Bit Unix-Millisekunden, danach Zufall.
 * Innerhalb derselben Millisekunde wird ein monotoner Zähler genutzt, damit die
 * IDs eines Prozesses streng aufsteigend sortieren.
 */
let lastMs = 0;
let counter = 0;

export function newId(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  let ms = now;
  if (ms <= lastMs) {
    // Gleiche (oder rückwärts gelaufene) Millisekunde: Zähler erhöhen.
    ms = lastMs;
    counter = (counter + 1) & 0xfff;
    if (counter === 0) ms = lastMs + 1;
  } else {
    counter = ((bytes[6] ?? 0) << 4) & 0x7ff;
  }
  lastMs = ms;

  // 48 Bit Zeitstempel (big endian)
  let t = ms;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = t % 256;
    t = Math.floor(t / 256);
  }
  // Version 7 + 12 Bit Zähler (rand_a)
  bytes[6] = 0x70 | ((counter >> 8) & 0x0f);
  bytes[7] = counter & 0xff;
  // Variante 10xx
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
