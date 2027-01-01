import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { auth as authInstance } from '@/lib/auth';

// Runs the real Better Auth instance against the real database, because the
// unit tests in auth.vitest.spec.ts mock Prisma and so cannot notice when
// the `account` table and Better Auth disagree about its columns (SYS-763).
const databaseUrl = process.env.DATABASE_URL;
const shouldRunIntegration =
    process.env.RUN_AUTH_INTEGRATION === 'true' && !!databaseUrl;
const describeIntegration = shouldRunIntegration ? describe : describe.skip;

const LOCAL_DATABASE_HOSTS = new Set([
    'localhost',
    '127.0.0.1',
    '::1',
    '[::1]',
]);

type AuthContext = Awaited<(typeof authInstance)['$context']>;

describeIntegration('Better Auth against the real database', () => {
    let context: AuthContext;
    let auth: typeof authInstance;
    const createdUserIds: string[] = [];
    const attemptedEmails: string[] = [];

    beforeAll(async () => {
        // The test creates and deletes users, so never let it near a shared
        // or production database.
        const { hostname } = new URL(databaseUrl ?? '');
        if (!LOCAL_DATABASE_HOSTS.has(hostname)) {
            throw new Error(
                `Refusing to run auth integration tests against ${hostname}: DATABASE_URL must point at a local database.`,
            );
        }

        ({ auth } = await import('@/lib/auth'));
        context = await auth.$context;
    });

    afterEach(async () => {
        // Account rows cascade-delete with their user.
        for (const userId of createdUserIds.splice(0)) {
            await context.internalAdapter.deleteUser(userId);
        }

        // A sign-up that fails part-way can leave its user row behind without
        // ever returning an id, so also sweep by the emails we tried.
        for (const email of attemptedEmails.splice(0)) {
            const found = await context.internalAdapter.findUserByEmail(email);
            if (found) {
                await context.internalAdapter.deleteUser(found.user.id);
            }
        }
    });

    const uniqueSuffix = () =>
        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    const newEmail = () => {
        const email = `auth-integration-${uniqueSuffix()}@example.test`;
        attemptedEmails.push(email);
        return email;
    };

    it('creates the credential account when a user signs up by email', async () => {
        const { user } = await auth.api.signUpEmail({
            body: {
                name: 'Auth Integration',
                email: newEmail(),
                password: 'correct-horse-battery-staple',
            },
        });
        createdUserIds.push(user.id);

        const accounts = await context.internalAdapter.findAccounts(user.id);

        expect(accounts).toHaveLength(1);
        expect(accounts[0]?.providerId).toBe('credential');
    });

    it.each(['google', 'microsoft'])(
        'links a %s account to an existing user',
        async (providerId) => {
            const user = await context.internalAdapter.createUser(
                {
                    name: 'Auth Integration',
                    email: newEmail(),
                    emailVerified: true,
                },
                { method: 'email-password' },
            );
            createdUserIds.push(user.id);

            await context.internalAdapter.linkAccount({
                userId: user.id,
                providerId,
                accountId: `${providerId}-${uniqueSuffix()}`,
                scope: 'openid,profile,email',
            });

            const accounts = await context.internalAdapter.findAccounts(
                user.id,
            );

            expect(accounts.map((account) => account.providerId)).toEqual([
                providerId,
            ]);
        },
    );

    it('allows the same provider account id at two different providers', async () => {
        const first = await context.internalAdapter.createUser(
            {
                name: 'Auth Integration',
                email: newEmail(),
                emailVerified: true,
            },
            { method: 'email-password' },
        );
        const second = await context.internalAdapter.createUser(
            {
                name: 'Auth Integration',
                email: newEmail(),
                emailVerified: true,
            },
            { method: 'email-password' },
        );
        createdUserIds.push(first.id, second.id);
        const accountId = `shared-${uniqueSuffix()}`;

        await context.internalAdapter.linkAccount({
            userId: first.id,
            providerId: 'google',
            accountId,
        });
        await context.internalAdapter.linkAccount({
            userId: second.id,
            providerId: 'microsoft',
            accountId,
        });

        const accounts = await context.internalAdapter.findAccounts(second.id);
        expect(accounts).toHaveLength(1);
    });
});
