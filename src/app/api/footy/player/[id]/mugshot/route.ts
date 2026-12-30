import type { NextRequest } from 'next/server';

import { PLACEHOLDER_MUGSHOT_PNG } from '@/assets/placeholders';
import { buildImageResponse, handleGET } from '@/lib/api';
import { CONTAINER_MUGSHOTS } from '@/lib/azureConfig';
import type { ImageResult } from '@/lib/blobImage';
import { fetchBlobOrFallback } from '@/lib/blobImage';
import playerService from '@/services/Player';

const DEFAULT_MUGSHOT_KEY = 'manofmystery.jpg';

/**
 * Retrieves the mugshot image of a player based on their ID.
 *
 * Most players have no photo, so a missing blob is normal: it falls back to
 * `manofmystery.jpg` in the same container, then to a bundled placeholder,
 * without raising any alert. Anonymous players and players without a login go
 * straight to the default.
 *
 * @param {Object} params - The parameters object.
 * @param {Record<string, string>} params.params - A record containing the player's ID.
 * @returns {Promise<ImageResult | null>} The mugshot (or fallback), or `null` when the ID is invalid or the player does not exist.
 * @throws {ExternalServiceError} When blob storage is unavailable (HTTP 503).
 */
async function getPlayerMugshot({
    params,
}: {
    params: Record<string, string>;
}): Promise<ImageResult | null> {
    const playerId = Number(params.id);
    if (Number.isNaN(playerId)) return null;

    const player = await playerService.getById(playerId);
    if (!player) return null;

    const playerLogin = player.anonymous
        ? null
        : await playerService.getLogin(params.id);

    return fetchBlobOrFallback(CONTAINER_MUGSHOTS, {
        key: playerLogin ? `${playerLogin}.jpg` : undefined,
        fallbackKey: DEFAULT_MUGSHOT_KEY,
        bundledFallback: PLACEHOLDER_MUGSHOT_PNG,
        bundledContentType: 'image/png',
        defaultContentType: 'image/jpeg',
        details: { resource: 'player-mugshot', playerId },
    });
}

/**
 * Handles the GET request for retrieving a player's mugshot.
 *
 * @param request - The incoming Next.js request object.
 * @param props - An object containing route parameters.
 * @param props.params - A promise resolving to a record of route parameters, including `id`.
 * @returns A response containing the player's mugshot, 404 for an unknown player, or 503 when storage is unavailable.
 */
export const GET = async (
    request: NextRequest,
    props: { params: Promise<Record<string, string>> },
) => {
    const params = await props.params;
    return handleGET(
        () => getPlayerMugshot({ params }),
        { params },
        { buildResponse: buildImageResponse },
    );
};
