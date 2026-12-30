import { sameOriginRequest, upstreamUrl } from "@/lib/flightdeckMode";

/**
 * Same-origin proxy to the Flightdeck server, so its session cookie and SSE
 * stream work from this app's origin. FLIGHTDECK_URL is read per request.
 */
const DEFAULT_UPSTREAM = "http://127.0.0.1:4000";

const DROP_REQUEST = new Set([
  "host",
  // Checked by sameOriginRequest, then withheld: upstream would compare it
  // with its own host and reject every proxied mutation.
  "origin",
  "connection",
  "content-length",
  // Node's fetch refuses to send Expect; this handler has already answered it.
  "expect",
  "accept-encoding",
  "transfer-encoding",
  "keep-alive",
  "upgrade",
]);
const DROP_RESPONSE = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "keep-alive",
]);

type Ctx = { params: Promise<{ path: string[] }> };

async function proxy(request: Request, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  const url = new URL(request.url);
  const target = upstreamUrl(
    process.env.FLIGHTDECK_URL || DEFAULT_UPSTREAM,
    path,
    url.search,
  );
  if (!target) return Response.json({ error: "Bad path" }, { status: 400 });

  if (
    !sameOriginRequest({
      method: request.method,
      origin: request.headers.get("origin"),
      host:
        request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
      fetchSite: request.headers.get("sec-fetch-site"),
    })
  )
    return Response.json(
      { error: "Cross-origin request rejected" },
      { status: 403 },
    );

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!DROP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });
  const hasBody = !["GET", "HEAD"].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(target, <RequestInit & { duplex: "half" }>{
      method: request.method,
      headers,
      // Streamed, not buffered: an oversized upload must not sit in this
      // process's memory while Flightdeck decides to reject it.
      body: hasBody ? request.body : undefined,
      duplex: "half",
      redirect: "manual",
      cache: "no-store",
      signal: request.signal,
    });
  } catch {
    return Response.json(
      { error: "Flightdeck server unreachable" },
      { status: 502 },
    );
  }
  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (!DROP_RESPONSE.has(k) && k !== "set-cookie") out.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) out.append("set-cookie", cookie);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export {
  proxy as GET,
  proxy as HEAD,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
};
