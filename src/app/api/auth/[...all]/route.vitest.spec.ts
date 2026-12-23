import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('better-auth/next-js', () => ({
    toNextJsHandler: vi.fn(() => ({
        GET: vi.fn(),
        POST: vi.fn(),
    })),
}));

vi.mock('@/lib/auth', () => ({
    auth: {},
}));

import { toNextJsHandler } from 'better-auth/next-js';

describe('auth/[...all]/route', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('exports GET and POST handlers from toNextJsHandler', async () => {
        const { GET, POST } = await import('@/app/api/auth/[...all]/route');

        expect(typeof GET).toBe('function');
        expect(typeof POST).toBe('function');
    });

    it('passes the auth instance to toNextJsHandler', async () => {
        await import('@/app/api/auth/[...all]/route');

        expect(toNextJsHandler as Mock).toHaveBeenCalledWith({});
    });
});
