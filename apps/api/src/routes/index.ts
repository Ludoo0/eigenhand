import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { adminRoutes } from "./admin.ts";
import { documentsRoutes } from "./documents.ts";
import { exportsRoutes } from "./exports.ts";
import { jobsRoutes } from "./jobs.ts";
import { mcpConnectionsRoutes } from "./mcp-connections.ts";
import { meRoutes } from "./me.ts";
import { privacyRoutes } from "./privacy.ts";
import { profilesRoutes } from "./profiles.ts";
import { publicRoutes } from "./public.ts";
import { samplesRoutes } from "./samples.ts";
import { worksheetsRoutes } from "./worksheets.ts";

/** Wird unter `/api/v1` eingehängt. Die Teil-Router sind vorerst leer. */
export const routes = new Hono<AppEnv>();

routes.route("/", publicRoutes);
routes.route("/", meRoutes);
routes.route("/", mcpConnectionsRoutes);
routes.route("/", privacyRoutes);
routes.route("/", adminRoutes);
routes.route("/", profilesRoutes);
routes.route("/", samplesRoutes);
routes.route("/", documentsRoutes);
routes.route("/", worksheetsRoutes);
routes.route("/", exportsRoutes);
routes.route("/", jobsRoutes);
