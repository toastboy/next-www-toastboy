import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

const currentDirname =
    typeof __dirname !== 'undefined'
        ? __dirname
        : path.dirname(fileURLToPath(import.meta.url));

// Local runs use the throwaway Playwright database and its dummy secrets (no
// 1Password needed). CI sets its own env vars, which must not be overridden.
if (!process.env.CI) {
    dotenv.config({
        path: path.join(currentDirname, '.env.playwright'),
        quiet: true,
    });
}

export default defineConfig({
    resolve: {
        alias: {
            '@': path.join(currentDirname, 'src'),
            prisma: path.join(currentDirname, 'prisma'),
            'server-only': path.join(
                currentDirname,
                'src/tests/__mocks__/server-only.ts',
            ),
            types: path.join(currentDirname, 'src/types'),
        },
    },
    test: {
        name: 'auth-integration-vitest',
        environment: 'node',
        globals: true,
        include: ['src/lib/auth.integration.vitest.spec.ts'],
    },
});
