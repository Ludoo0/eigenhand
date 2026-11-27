import { paths } from "@gng/api-contract";
import { GlyphLibrary } from "@gng/ink-core";
import { useQuery } from "@tanstack/react-query";
import { api, isApiError } from "@/lib/api";

/**
 * Glyphenbibliothek des Profils. 404 oder leer ergibt `null` (dann Demo-Bibliothek).
 * Gecacht pro Profil; der contentHash der Bibliothek dient als Versionskennung.
 */
export function useGlyphLibrary(profileId: string) {
  return useQuery({
    queryKey: ["glyph-library", profileId],
    staleTime: 5 * 60_000,
    retry: false,
    structuralSharing: false,
    queryFn: async (): Promise<GlyphLibrary | null> => {
      try {
        const lib = await api(paths.profiles.glyphLibrary(profileId), { schema: GlyphLibrary });
        return lib.glyphs.length > 0 ? lib : null;
      } catch (e) {
        if (isApiError(e) && e.status === 404) return null;
        throw e;
      }
    },
  });
}
