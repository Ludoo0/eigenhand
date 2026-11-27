/** Kurzform eines User-Agents ("Safari · iPadOS"), damit die Session-Liste lesbar ist und nichts Feines verrät. */
export function shortDevice(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /(Chrome|CriOS)\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /iPad/.test(ua)
    ? "iPadOS"
    : /iPhone/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  return os ? `${browser} · ${os}` : browser;
}

/** Maskierte IP: IPv4 ohne letztes Oktett, IPv6 nur die ersten 4 Gruppen. Nie die volle Adresse. */
export function ipHint(ip: string | null | undefined): string | null {
  if (!ip) return null;
  if (ip.includes(":")) return `${ip.split(":").slice(0, 4).join(":")}::/64`;
  const p = ip.split(".");
  return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}.x` : null;
}
