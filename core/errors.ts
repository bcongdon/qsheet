export type HttpError = Error & { statusCode: number };

/** An error the server answers with `statusCode`. The message is shown to whoever sent the request. */
export function httpError(statusCode: number, message: string): HttpError {
  return Object.assign(new Error(message), { statusCode });
}

/** A submitted answer that is malformed, or that its question could not have produced. */
export const badRequest = (message: string) => httpError(400, message);

/** What a caught value says went wrong. Anything can be thrown, so TypeScript doesn't take it for an Error. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A caught error's `code` (Node's, such as 'ENOENT'), `statusCode` or `status` (HTTP), if it has one. */
export function errorField(error: unknown, field: 'code'): string | undefined;
export function errorField(error: unknown, field: 'statusCode' | 'status'): number | undefined;
export function errorField(error: unknown, field: string): unknown {
  return error instanceof Error ? (error as unknown as Record<string, unknown>)[field] : undefined;
}
