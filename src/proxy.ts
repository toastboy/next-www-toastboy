import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { buildCsp } from '@/lib/csp';

export function proxy(request: NextRequest) {
    const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
    const csp = buildCsp(nonce, process.env.NODE_ENV !== 'production');

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-pathname', request.nextUrl.pathname);
    requestHeaders.set('x-nonce', nonce);
    // Next.js reads the nonce from the request's CSP header to apply it to its
    // own scripts.
    requestHeaders.set('Content-Security-Policy', csp);

    const response = NextResponse.next({
        request: { headers: requestHeaders },
    });
    response.headers.set('Content-Security-Policy', csp);

    return response;
}

export const config = {
    matcher: ['/((?!_next/static|_next/image|favicon\\.ico|monitoring).*)'],
};
