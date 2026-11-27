import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";

/** WebAuthn braucht einen Secure Context (HTTPS oder localhost) und die Browser-API. */
export function passkeySupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext === true &&
    typeof window.PublicKeyCredential !== "undefined"
  );
}

const make = () => createAuthClient({ plugins: [passkeyClient()] });
let client: ReturnType<typeof make> | null = null;

/** Lazy, damit Tests und Seiten ohne Passkey den Client nicht anlegen. */
export function getAuthClient(): ReturnType<typeof make> {
  client ??= make();
  return client;
}
