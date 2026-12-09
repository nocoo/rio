import type { ApiErrorBody } from "../shared/types";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(
  path: string,
  body?: unknown,
  method = "POST",
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(
    `/api${path}`,
    body === undefined
      ? { signal }
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        },
  );
  const data = (await response.json()) as T & ApiErrorBody;
  if (!response.ok)
    throw new ApiError(
      data.error?.message || `Request failed (${response.status})`,
      response.status,
    );
  return data;
}
