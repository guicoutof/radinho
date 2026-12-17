import { errorMessage, errorStatus, type ErrorCode, type ErrorResponse } from "@radinho/shared";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Erro de negócio com um código da tabela da seção 11 do LLD. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string = errorMessage(code),
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function errorJson(c: Context, code: ErrorCode, message: string = errorMessage(code)) {
  const body: ErrorResponse = { error: { code, message } };
  return c.json(body, errorStatus(code) as ContentfulStatusCode);
}
