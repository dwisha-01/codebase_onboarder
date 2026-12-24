/** A fake API for screen tests: `METHOD /path` -> JSON body (or a Response for streams/errors). */
export type Route = (url: URL, init: RequestInit) => unknown;

export function fakeServer(routes: Record<string, Route>) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetch = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const handler = routes[`${init.method ?? 'GET'} ${url.pathname}`];
    if (!handler)
      return new Response(
        JSON.stringify({ error: { code: 'not_found', message: `No fake for ${url.pathname}` } }),
        { status: 404 },
      );
    const result = handler(url, init);
    return result instanceof Response
      ? result
      : new Response(JSON.stringify(result), { status: 200 });
  });
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

/** A Server-Sent Events response with these events, as the Ask stream sends them. */
export function sseResponse(events: unknown[]): Response {
  const text = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // Split mid-event to prove the reader joins chunks.
      const cut = Math.floor(bytes.length / 2);
      controller.enqueue(bytes.slice(0, cut));
      controller.enqueue(bytes.slice(cut));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

export function jsonError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), { status });
}
