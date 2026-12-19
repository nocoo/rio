import { z } from "zod";

import { AppError } from "./errors";
import type { GatewayRow } from "./models";
import { liveInstructions } from "./voice-context";
import { voiceCredentials, type VoiceSettingsRow } from "./voice-settings";

function providerError(status: number, control = false): AppError {
  if (status === 401 || status === 403)
    return new AppError(
      502,
      "AZURE_AUTH_REJECTED",
      "Azure rejected the credential or this resource cannot use GPT-Live. Check Voice settings and model access.",
    );
  if (status === 404)
    return control
      ? new AppError(
          502,
          "AZURE_SESSION_MISSING",
          "Azure could not find this voice session. Its control connection could not be attached.",
        )
      : new AppError(
          502,
          "AZURE_DEPLOYMENT_MISSING",
          "Azure could not find GPT-Live at this endpoint. Check the resource and deployment name.",
        );
  if (status === 429)
    return new AppError(
      429,
      "AZURE_CAPACITY",
      "Azure is at its voice capacity limit. Wait before starting another call.",
    );
  return new AppError(
    502,
    "AZURE_REQUEST_REJECTED",
    control
      ? `Azure could not attach the voice control connection (HTTP ${status}). Check the resource API key in Voice settings.`
      : `Azure could not start the voice connection (HTTP ${status}). Check the deployment and supported voice.`,
  );
}

export async function createAzureSession(
  env: Env,
  settings: VoiceSettingsRow,
  sdp: string,
  gateway: Pick<GatewayRow, "name" | "voice" | "prompt">,
) {
  const { apiKey } = await voiceCredentials(env, settings);
  let response: Response;
  try {
    response = await fetch(`${settings.endpoint}/openai/v1/live/sessions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        session: {
          model: settings.deployment,
          instructions: liveInstructions(gateway),
          audio: { output: { voice: gateway.voice } },
          delegation: { type: "client" },
        },
        transport: { type: "webrtc", sdp },
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new AppError(
      503,
      "AZURE_START_UNCONFIRMED",
      "Azure did not confirm session creation. This request will not be repeated automatically. Final voice usage is unconfirmed.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw providerError(response.status);
  }
  const result = z
    .object({
      session: z.object({ id: z.string().min(1).max(256) }),
      transport: z.object({ type: z.literal("webrtc"), sdp: z.string().min(1).max(64_000) }),
    })
    .safeParse(await response.json());
  if (!result.success)
    throw new AppError(
      502,
      "AZURE_RESPONSE_INVALID",
      "Azure returned an unsupported session response. Session creation will not be repeated.",
    );
  return result.data;
}

export async function attachAzureSession(
  env: Env,
  settings: VoiceSettingsRow,
  id: string,
): Promise<WebSocket> {
  const { apiKey } = await voiceCredentials(env, settings);
  let response: Response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    response = await fetch(
      `${settings.endpoint}/openai/v1/live/sessions/${encodeURIComponent(id)}/attach`,
      {
        headers: { Upgrade: "websocket", "api-key": apiKey },
        redirect: "manual",
        signal: controller.signal,
      },
    );
  } catch {
    throw new AppError(
      503,
      "AZURE_CONTROL_UNREACHABLE",
      "The voice control connection could not be established.",
    );
  } finally {
    clearTimeout(timeout);
  }
  if (response.status !== 101 || !response.webSocket) {
    await response.body?.cancel();
    throw providerError(response.status, true);
  }
  return response.webSocket;
}
