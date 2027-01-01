/**
 * Builds the Content-Security-Policy for a response.
 *
 * @param nonce - Per-request nonce that Next.js applies to its own scripts.
 * @param isDev - Whether the app runs in development, which needs
 * 'unsafe-eval' for React's debugging features.
 * @returns The policy as a single header value.
 */
export function buildCsp(nonce: string, isDev: boolean): string {
    return [
        `default-src 'self'`,
        // 'strict-dynamic' lets the nonced Next.js bootstrap load its chunks.
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
        // Mantine injects inline styles.
        `style-src 'self' 'unsafe-inline'`,
        `img-src 'self' blob: data:`,
        `font-src 'self' data:`,
        // Sentry goes through the same-origin /monitoring tunnel; Replay runs
        // in a blob: worker.
        `connect-src 'self'`,
        `worker-src 'self' blob:`,
        // The venue map on the info page is a Google Maps embed.
        `frame-src https://www.google.com/maps/embed`,
        `object-src 'none'`,
        `base-uri 'self'`,
        // Does not fall back to default-src. Sign-in goes through fetch and
        // navigation, not form posts, so 'self' is enough.
        `form-action 'self'`,
        `frame-ancestors 'none'`,
    ].join('; ');
}
