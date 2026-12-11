const requestIdPattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export function requestIdFromHeaders(headers: Headers) {
  const requestId = headers.get("x-request-id");
  return requestId && requestIdPattern.test(requestId) ? requestId : crypto.randomUUID();
}
