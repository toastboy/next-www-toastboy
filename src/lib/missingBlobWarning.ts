import 'server-only';

import debug from 'debug';

import { captureWarning } from '@/lib/observability/sentry';

const log = debug('footy:api');

/**
 * Entities already warned about by this process, so a page full of `<img>`
 * tags for one broken badge raises a single alert rather than one per request.
 */
const warned = new Set<string>();

/**
 * Raises a warning-level alert that a blob expected to exist is missing and
 * has been replaced by a placeholder. Only the first occurrence per
 * resource/entity in this process is sent to Sentry.
 *
 * @param resource Resource kind, for example `club-badge` or `country-flag`.
 * @param entityId Identifier of the club / country the blob belongs to.
 */
export function warnMissingBlobOnce(resource: string, entityId: string): void {
    const marker = `${resource}:${entityId}`;
    log(`Missing ${resource} blob for ${entityId}; serving placeholder`);

    if (warned.has(marker)) return;
    warned.add(marker);

    captureWarning(`Missing ${resource} blob for ${entityId}`, {
        layer: 'route',
        action: resource,
        extra: { resource, entityId },
        fingerprint: ['missing-blob', resource, entityId],
    });
}
