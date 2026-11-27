/** Every error the API can return, with its HTTP status (spec §5.4, §5.5). */
const ERRORS = {
  invalid_request: 400,
  invalid_dataset: 400,
  passcode: 401,
  unauthorized: 401,
  budget_exhausted: 402,
  not_found: 404,
  too_large: 413,
  refused: 422,
  missing_columns: 422,
  quota: 429,
  internal: 500,
  config: 500,
  storage_full: 503,
} as const;

export type ErrorCode = keyof typeof ERRORS;

export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    this.status = ERRORS[code];
  }
}

export class ValidationError extends AppError {
  constructor(
    message: string,
    details?: Record<string, unknown>,
    code: "invalid_request" | "invalid_dataset" = "invalid_request",
  ) {
    super(code, message, details);
  }
}

export class PasscodeError extends AppError {
  constructor(message = "Enter the passcode to continue.") {
    super("passcode", message);
  }
}

export class UnauthorizedError extends AppError {
  constructor() {
    super("unauthorized", "Not authorized.");
  }
}

export class BudgetError extends AppError {
  constructor(message = "The AI budget for this app is used up. Samples still work.") {
    super("budget_exhausted", message);
  }
}

export class NotFoundError extends AppError {
  constructor(what: string) {
    super("not_found", `${what} was not found.`);
  }
}

export class TooLargeError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("too_large", message, details);
  }
}

export class RefusedError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("refused", message, details);
  }
}

export class MissingColumnsError extends AppError {
  constructor(readonly missing: string[]) {
    super("missing_columns", `This file is missing columns the pack needs: ${missing.join(", ")}.`, {
      missing,
    });
  }
}

export class QuotaError extends AppError {
  constructor(message = "Daily limit reached. Try again tomorrow.") {
    super("quota", message);
  }
}

export class StorageFullError extends AppError {
  constructor() {
    super("storage_full", "Storage is nearly full, so new uploads are paused. Samples still work.");
  }
}

export class ConfigError extends AppError {
  constructor(missing: string[]) {
    super("config", `Server configuration is incomplete: ${missing.join(", ")}.`);
  }
}

/** JSON body for an error. Unknown errors never leak their message. */
export function errorBody(error: unknown): { error: { code: ErrorCode; message: string } } {
  if (error instanceof AppError) return { error: { code: error.code, message: error.message } };
  return { error: { code: "internal", message: "Something went wrong. Please try again." } };
}

export function errorResponse(error: unknown): Response {
  const status = error instanceof AppError ? error.status : 500;
  return Response.json(errorBody(error), { status });
}
