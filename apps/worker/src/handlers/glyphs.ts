import type { DataCrypto } from "@gng/api/crypto";
import type { Db } from "@gng/api/db";
import { buildAndStoreLibrary } from "@gng/api/services/library";

export interface GlyphsBuildData {
  accountId: string;
  profileId: string;
}

/** Job `glyphs.build`: Bibliothek aus den abgeschlossenen Sitzungen bauen und aktivieren. */
export async function handleGlyphsBuild(
  deps: { db: Db; dataCrypto: DataCrypto },
  data: GlyphsBuildData,
) {
  return buildAndStoreLibrary(deps, { accountId: data.accountId, profileId: data.profileId });
}
