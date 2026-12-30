import { account } from "./account";
import { admin } from "./admin";
import { auth } from "./auth";
import { common } from "./common";
import { editor } from "./editor";
import { errors } from "./errors";
import { exporting } from "./exporting";
import { home } from "./home";
import { layout } from "./layout";
import { onboarding } from "./onboarding";
import { privacy } from "./privacy";
import { profiles } from "./profiles";
import { recorder } from "./recorder";
import { sets } from "./sets";
import { settings } from "./settings";
import { titles } from "./titles";
import { worksheet } from "./worksheet";

/** Deutsch ist die Quelle der Schlüssel; `en` muss dieselbe Form haben, sonst schlägt der Typecheck fehl. */
export const de = {
  account,
  admin,
  auth,
  common,
  editor,
  errors,
  exporting,
  home,
  layout,
  onboarding,
  privacy,
  profiles,
  recorder,
  sets,
  settings,
  titles,
  worksheet,
};
export type Messages = typeof de;
