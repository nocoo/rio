import { Hono } from "hono";
import { z } from "zod";

import type { VoiceSettings } from "../shared/voice";
import { seal, unseal } from "./crypto";
import { AppError } from "./errors";
import type { AppEnv } from "./index";
import { parse } from "./validation";

export interface VoiceSettingsRow {
  owner_id: string;
  endpoint: string;
  deployment: string;
  credentials: string;
  updated_at: string;
}

const secretSchema = z.object({ apiKey: z.string().min(1) });
const settingsSchema = z
  .object({
    endpoint: z
      .string()
      .trim()
      .max(255)
      .transform((value) => {
        let url: URL;
        try {
          url = new URL(value);
        } catch {
          throw new AppError(
            400,
            "INVALID_AZURE_ENDPOINT",
            "Enter your Azure Foundry resource’s HTTPS endpoint.",
          );
        }
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.port ||
          url.search ||
          url.hash ||
          !["/", "/openai/v1", "/openai/v1/"].includes(url.pathname) ||
          !/^[a-z0-9][a-z0-9-]*\.(openai\.azure\.com|services\.ai\.azure\.com)$/.test(url.hostname)
        ) {
          throw new AppError(
            400,
            "INVALID_AZURE_ENDPOINT",
            "Use your Azure resource endpoint, such as https://my-resource.openai.azure.com.",
          );
        }
        return url.origin;
      }),
    deployment: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9._-]+$/, "Enter the deployment name from Azure Foundry."),
    apiKey: z.string().trim().max(2048),
  })
  .strict();

export async function voiceSettings(env: Env, owner: string): Promise<VoiceSettingsRow | null> {
  return env.DB.prepare("SELECT * FROM voice_settings WHERE owner_id = ?")
    .bind(owner)
    .first<VoiceSettingsRow>();
}

export async function voiceCredentials(env: Env, row: VoiceSettingsRow) {
  return unseal(row.credentials, env.ENCRYPTION_KEY, `${row.owner_id}:azure-live`, secretSchema);
}

function view(row: VoiceSettingsRow): VoiceSettings {
  return {
    endpoint: row.endpoint,
    deployment: row.deployment,
    hasKey: true,
    updatedAt: row.updated_at,
  };
}

export const voiceSettingsRoutes = new Hono<AppEnv>();

voiceSettingsRoutes.get("/", async (c) => {
  const row = await voiceSettings(c.env, c.get("user").id);
  return c.json({ settings: row ? view(row) : null });
});

voiceSettingsRoutes.put("/", async (c) => {
  const owner = c.get("user").id;
  const input = parse(settingsSchema, await c.req.json());
  const existing = await voiceSettings(c.env, owner);
  if (!input.apiKey && (!existing || input.endpoint !== existing.endpoint)) {
    throw new AppError(
      400,
      "AZURE_KEY_REQUIRED",
      "Enter the API key for this Azure resource. Changing endpoints requires its matching key.",
    );
  }
  const credentials = input.apiKey
    ? await seal({ apiKey: input.apiKey }, c.env.ENCRYPTION_KEY, `${owner}:azure-live`)
    : existing!.credentials;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO voice_settings (owner_id, endpoint, deployment, credentials, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(owner_id) DO UPDATE SET endpoint = excluded.endpoint, deployment = excluded.deployment, credentials = excluded.credentials, updated_at = excluded.updated_at`,
  )
    .bind(owner, input.endpoint, input.deployment, credentials, now)
    .run();
  return c.json({ settings: view({ owner_id: owner, ...input, credentials, updated_at: now }) });
});
