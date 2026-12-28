import type { Handle } from '@sveltejs/kit/hooks';

const internalApi = process.env.API_INTERNAL_URL ?? 'http://localhost:3001/api';

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname === '/api' || event.url.pathname.startsWith('/api/')) {
    const target = `${internalApi}${event.url.pathname.slice(4)}${event.url.search}`;
    const headers = new Headers(event.request.headers);
    headers.delete('host');
    // Replace any client-supplied forwarding chain with SvelteKit's resolved
    // address. The API trusts exactly this web proxy hop for rate limiting.
    headers.set('x-forwarded-for', event.getClientAddress());
    const cookie = event.request.headers.get('cookie');
    if (cookie) headers.set('cookie', cookie);
    const method = event.request.method;
    const body = method === 'GET' || method === 'HEAD' ? undefined : await event.request.arrayBuffer();
    const upstream = await event.fetch(new Request(target, { method, headers, body, redirect: 'manual' }));
    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.set('x-content-type-options', 'nosniff');
    responseHeaders.set('referrer-policy', 'no-referrer');
    responseHeaders.set('x-frame-options', 'DENY');
    responseHeaders.set('content-security-policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  }

  const response = await resolve(event);
  response.headers.set('referrer-policy', 'no-referrer');
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('x-frame-options', 'DENY');
  response.headers.set('content-security-policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  return response;
};
