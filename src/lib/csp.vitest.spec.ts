import { describe, expect, it } from 'vitest';

import { buildCsp } from '@/lib/csp';

describe('buildCsp', () => {
    it('allows only the nonced scripts and their dependencies in production', () => {
        const csp = buildCsp('abc123', false);

        expect(csp).toContain(
            `script-src 'self' 'nonce-abc123' 'strict-dynamic'`,
        );
        expect(csp).not.toContain('unsafe-eval');
    });

    it('allows unsafe-eval for scripts in development only', () => {
        expect(buildCsp('abc123', true)).toContain(`'unsafe-eval'`);
    });

    it('forbids plugins, framing and foreign base URIs', () => {
        const csp = buildCsp('abc123', false);

        expect(csp).toContain(`object-src 'none'`);
        expect(csp).toContain(`frame-ancestors 'none'`);
        expect(csp).toContain(`base-uri 'self'`);
    });

    it('lets only the Google Maps embed be framed', () => {
        const csp = buildCsp('abc123', false);

        expect(csp).toContain(`frame-src https://www.google.com/maps/embed;`);
        expect(csp).not.toMatch(/frame-src[^;]*'self'/);
    });

    it('restricts form submissions to the same origin', () => {
        expect(buildCsp('abc123', false)).toContain(`form-action 'self'`);
        expect(buildCsp('abc123', true)).toContain(`form-action 'self'`);
    });
});
