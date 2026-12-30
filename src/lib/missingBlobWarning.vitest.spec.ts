import { vi } from 'vitest';

vi.mock('@/lib/observability/sentry');

describe('warnMissingBlobOnce', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.clearAllMocks();
    });

    it('raises a warning-level alert naming the resource and entity', async () => {
        const { captureWarning } = await import('@/lib/observability/sentry');
        const { warnMissingBlobOnce } =
            await import('@/lib/missingBlobWarning');

        warnMissingBlobOnce('club-badge', '7');

        expect(captureWarning).toHaveBeenCalledTimes(1);
        expect(captureWarning).toHaveBeenCalledWith(
            'Missing club-badge blob for 7',
            {
                layer: 'route',
                action: 'club-badge',
                extra: { resource: 'club-badge', entityId: '7' },
                fingerprint: ['missing-blob', 'club-badge', '7'],
            },
        );
    });

    it('alerts only once per resource and entity', async () => {
        const { captureWarning } = await import('@/lib/observability/sentry');
        const { warnMissingBlobOnce } =
            await import('@/lib/missingBlobWarning');

        warnMissingBlobOnce('country-flag', 'NOR');
        warnMissingBlobOnce('country-flag', 'NOR');
        warnMissingBlobOnce('country-flag', 'SWE');
        warnMissingBlobOnce('club-badge', 'NOR');

        expect(captureWarning).toHaveBeenCalledTimes(3);
    });
});
