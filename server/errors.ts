export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 502 | 503 | 504,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
