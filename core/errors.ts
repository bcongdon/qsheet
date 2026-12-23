/** An error the server answers with `statusCode`. The message is shown to whoever sent the request. */
export function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

/** A submitted answer that is malformed, or that its question could not have produced. */
export const badRequest = (message) => httpError(400, message);
