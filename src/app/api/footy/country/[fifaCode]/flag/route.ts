import type { NextRequest } from 'next/server';

import { PLACEHOLDER_FLAG_PNG } from '@/assets/placeholders';
import { buildImageResponse, handleGET } from '@/lib/api';
import { CONTAINER_COUNTRIES } from '@/lib/azureConfig';
import type { ImageResult } from '@/lib/blobImage';
import { fetchBlobOrFallback } from '@/lib/blobImage';
import { warnMissingBlobOnce } from '@/lib/missingBlobWarning';
import countryService from '@/services/Country';

/**
 * Retrieves the flag image of a country from Azure Blob Storage.
 *
 * A valid country whose flag blob is missing gets a bundled placeholder and a
 * warning-level alert; an unknown country yields `null` (404).
 *
 * @param params - An object containing the route parameters, including the `fifaCode` of the country.
 * @returns The flag (or placeholder), or `null` when the country does not exist.
 * @throws {ExternalServiceError} When blob storage is unavailable (HTTP 503).
 */
async function getCountryFlag({
    params,
}: {
    params: Record<string, string>;
}): Promise<ImageResult | null> {
    const fifaCode = params.fifaCode.toUpperCase();

    const country = await countryService.get(fifaCode);
    if (!country) return null;

    return fetchBlobOrFallback(CONTAINER_COUNTRIES, {
        key: `${fifaCode}.png`,
        bundledFallback: PLACEHOLDER_FLAG_PNG,
        bundledContentType: 'image/png',
        defaultContentType: 'image/png',
        onFallback: () => {
            warnMissingBlobOnce('country-flag', fifaCode);
        },
        details: { resource: 'country-flag', fifaCode },
    });
}

/**
 * Handles the GET request for retrieving the flag of a country based on its FIFA code.
 *
 * @param request - The incoming Next.js request object.
 * @param props - An object containing route parameters.
 * @param props.params - A promise resolving to a record of route parameters, including the `fifaCode` of the country.
 * @returns A response containing the country's flag image, 404 for an unknown country, or 503 when storage is unavailable.
 */
export const GET = async (
    request: NextRequest,
    props: { params: Promise<Record<string, string>> },
) => {
    const params = await props.params;
    return handleGET(
        () => getCountryFlag({ params }),
        { params },
        { buildResponse: buildImageResponse },
    );
};
