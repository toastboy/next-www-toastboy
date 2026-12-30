import type { NextRequest } from 'next/server';

import { PLACEHOLDER_BADGE_PNG } from '@/assets/placeholders';
import { buildImageResponse, handleGET } from '@/lib/api';
import { CONTAINER_CLUBS } from '@/lib/azureConfig';
import type { ImageResult } from '@/lib/blobImage';
import { fetchBlobOrFallback } from '@/lib/blobImage';
import { warnMissingBlobOnce } from '@/lib/missingBlobWarning';
import clubService from '@/services/Club';

/**
 * Retrieves the badge image for a club from Azure Blob Storage.
 *
 * A valid club whose badge blob is missing gets a bundled placeholder and a
 * warning-level alert; an unknown club yields `null` (404).
 *
 * @param {Object} params - The parameters object.
 * @param {Record<string, string>} params.params - A record containing the club ID as a string.
 * @returns {Promise<ImageResult | null>} The badge (or placeholder), or `null` when the club does not exist.
 * @throws {ExternalServiceError} When blob storage is unavailable (HTTP 503).
 */
async function getClubBadge({
    params,
}: {
    params: Record<string, string>;
}): Promise<ImageResult | null> {
    const clubId = Number(params.id);
    if (!Number.isInteger(clubId)) return null;

    const club = await clubService.get(clubId);
    if (!club) return null;

    return fetchBlobOrFallback(CONTAINER_CLUBS, {
        key: `${clubId}.png`,
        bundledFallback: PLACEHOLDER_BADGE_PNG,
        bundledContentType: 'image/png',
        defaultContentType: 'image/png',
        onFallback: () => {
            warnMissingBlobOnce('club-badge', String(clubId));
        },
        details: { resource: 'club-badge', clubId },
    });
}

/**
 * Handles the GET request for fetching a club badge.
 *
 * @param request - The incoming Next.js request object.
 * @param props - An object containing route parameters.
 * @param props.params - A promise resolving to a record of route parameters, including the `id` of the club.
 * @returns A response containing the club badge image, 404 for an unknown club, or 503 when storage is unavailable.
 */
export const GET = async (
    request: NextRequest,
    props: { params: Promise<Record<string, string>> },
) => {
    const params = await props.params;
    return handleGET(
        () => getClubBadge({ params }),
        { params },
        { buildResponse: buildImageResponse },
    );
};
