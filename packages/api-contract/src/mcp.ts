/** Verbundene KI-Assistenten (MCP-Server mit OAuth, ADR-0026). */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";

/** `write` schließt Lesen ein. */
export const MCP_SCOPES = ["read", "write"] as const;
export const McpScope = z.enum(MCP_SCOPES);
export type McpScope = z.infer<typeof McpScope>;

export const McpConnection = z.object({
  id: Uuid,
  /** Name, den der Assistent bei der Registrierung angibt (nicht geprüft). */
  name: z.string(),
  scope: McpScope,
  createdAt: IsoDateTime,
  lastUsedAt: IsoDateTime.nullable(),
});
export type McpConnection = z.infer<typeof McpConnection>;

export const McpConnectionList = z.object({ items: z.array(McpConnection) });
export type McpConnectionList = z.infer<typeof McpConnectionList>;

/** Signierte Anfrage aus `/connect?request=…`. */
const SignedRequest = z.string().min(1).max(12_000);

export const McpRequestQuery = z.object({ request: SignedRequest });
export type McpRequestQuery = z.infer<typeof McpRequestQuery>;

/** Was die Freigabeseite anzeigt. */
export const McpRequestInfo = z.object({
  clientName: z.string(),
  /** Höchstens dieses Recht wurde angefragt. */
  scope: McpScope,
  /** Host (oder App-Schema), zu dem es nach der Entscheidung zurückgeht. */
  redirectTarget: z.string(),
});
export type McpRequestInfo = z.infer<typeof McpRequestInfo>;

export const McpDecisionBody = z.object({
  request: SignedRequest,
  allow: z.boolean(),
  scope: McpScope.default("read"),
});
export type McpDecisionBody = z.infer<typeof McpDecisionBody>;

export const McpDecisionResponse = z.object({ redirectTo: z.string() });
export type McpDecisionResponse = z.infer<typeof McpDecisionResponse>;
