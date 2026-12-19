import { z } from "zod";

import { version } from "../package.json";
import { gatewayCredentialsSchema, unseal } from "./crypto";
import { AppError } from "./errors";
import type { GatewayRow } from "./models";

const objectSchema = z.record(z.string(), z.unknown());

export async function readJson(
  response: Response,
  limit = 8 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  if (!response.body)
    throw new AppError(502, "GATEWAY_RESPONSE_INVALID", "The gateway returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit)
        throw new AppError(
          502,
          "GATEWAY_RESPONSE_TOO_LARGE",
          "This gateway response is too large to display.",
        );
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return objectSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw new AppError(
      502,
      "GATEWAY_RESPONSE_INVALID",
      "The gateway returned an unexpected response.",
    );
  }
}

export async function hermes(
  env: Env,
  gateway: GatewayRow,
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {},
): Promise<Response> {
  const credentials = await unseal(
    gateway.credentials,
    env.ENCRYPTION_KEY,
    `${gateway.owner_id}:${gateway.id}`,
    gatewayCredentialsSchema,
  );
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  const headers = new Headers({
    "User-Agent": `Rio/${version}`,
    Authorization: `Bearer ${credentials.apiKey}`,
    "CF-Access-Client-Id": credentials.accessClientId,
    "CF-Access-Client-Secret": credentials.accessClientSecret,
    Accept: path.endsWith("/events") ? "text/event-stream" : "application/json",
  });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);
  let response: Response;
  try {
    response = await fetch(`${gateway.url}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: "manual",
      signal: options.signal
        ? AbortSignal.any([options.signal, controller.signal])
        : controller.signal,
    });
  } catch {
    throw new AppError(
      503,
      "GATEWAY_UNREACHABLE",
      "The gateway is unreachable. Check that this machine and its tunnel are online.",
    );
  } finally {
    clearTimeout(timeout);
  }
  if (response.ok) return response;
  await response.body?.cancel();
  if (response.status >= 300 && response.status < 400)
    throw new AppError(
      502,
      "ACCESS_REJECTED",
      "Cloudflare Access rejected the service credentials. Check this agent in Settings.",
    );
  if (response.status === 401)
    throw new AppError(
      502,
      "HERMES_AUTH_REJECTED",
      "Hermes rejected this agent’s API key. Check it in Settings.",
    );
  if (response.status === 403)
    throw new AppError(
      502,
      "ACCESS_REJECTED",
      "Access to this gateway was denied. Check the service token and policy.",
    );
  if (response.status === 404)
    throw new AppError(
      404,
      "GATEWAY_RESOURCE_MISSING",
      "The gateway could not find this session or task.",
    );
  if (response.status === 409)
    throw new AppError(
      409,
      "GATEWAY_CONFLICT",
      "This action no longer matches the current task state. Refresh its status.",
    );
  if (response.status === 429)
    throw new AppError(
      429,
      "GATEWAY_BUSY",
      "This gateway is busy. Wait for its current work to finish.",
    );
  if (response.status >= 500)
    throw new AppError(
      503,
      "GATEWAY_UNAVAILABLE",
      "The gateway or its tunnel is temporarily unavailable. Your conversation is preserved.",
    );
  throw new AppError(
    502,
    "GATEWAY_REQUEST_REJECTED",
    "The gateway could not accept this request. Check its capabilities and configuration.",
  );
}

export async function hermesJson(
  env: Env,
  gateway: GatewayRow,
  path: string,
  options: Parameters<typeof hermes>[3] = {},
): Promise<Record<string, unknown>> {
  return readJson(await hermes(env, gateway, path, options));
}
