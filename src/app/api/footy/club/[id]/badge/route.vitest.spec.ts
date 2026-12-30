import { Readable } from 'stream';
import request from 'supertest';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

vi.mock('@/lib/azure');
vi.mock('@/lib/missingBlobWarning');
vi.mock('@/lib/observability/sentry');
vi.mock('services/Club');

import { GET } from '@/app/api/footy/club/[id]/badge/route';
import { PLACEHOLDER_BADGE_PNG } from '@/assets/placeholders';
import azureCache from '@/lib/azure';
import { warnMissingBlobOnce } from '@/lib/missingBlobWarning';
import { captureUnexpectedError } from '@/lib/observability/sentry';
import clubService from '@/services/Club';
import { createMockApp, imageResponseHandler } from '@/tests/lib/api/common';
import { defaultClub } from '@/tests/mocks/data/club';
import { loadBinaryFixture } from '@/tests/shared/fixtures';

const testRoute = '/api/footy/club/1/badge';
const mockApp = createMockApp(
    GET,
    { path: testRoute, params: Promise.resolve({ id: '1' }) },
    imageResponseHandler,
);
const containerClient = azureCache.getContainerClient('clubs');
const blobClient = containerClient.getBlobClient('1.png') as unknown as {
    download: Mock;
};
const blobNotFound = Object.assign(new Error('BlobNotFound'), {
    statusCode: 404,
});

describe('club badge API route', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clubService.get as Mock).mockResolvedValue(defaultClub);
    });

    it('returns the badge PNG when the blob exists', async () => {
        const mockBuffer = loadBinaryFixture('mocks/data/football.png');
        blobClient.download.mockResolvedValue({
            readableStreamBody: Readable.from([mockBuffer]),
            contentType: 'image/png',
        });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.body).toEqual(mockBuffer);
        expect(containerClient.getBlobClient).toHaveBeenCalledWith('1.png');
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });

    it('returns 404 for a club that does not exist', async () => {
        (clubService.get as Mock).mockResolvedValue(null);

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(404);
        expect(blobClient.download).not.toHaveBeenCalled();
    });

    it('returns 404 for a non-numeric club id', async () => {
        const response = await GET(
            new Request('http://localhost/api/footy/club/abc/badge') as never,
            { params: Promise.resolve({ id: 'abc' }) },
        );

        expect(response.status).toBe(404);
        expect(clubService.get).not.toHaveBeenCalled();
    });

    it('serves the bundled placeholder and warns when the badge blob is missing', async () => {
        blobClient.download.mockRejectedValue(blobNotFound);

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.body).toEqual(PLACEHOLDER_BADGE_PNG);
        expect(warnMissingBlobOnce).toHaveBeenCalledWith('club-badge', '1');
    });

    it('returns 503 and captures an error when the badge download does not return a body', async () => {
        blobClient.download.mockResolvedValue({});

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(503);
        expect(response.text).toBe(
            'Error: A required service is currently unavailable.',
        );
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });

    it('returns 503 and captures an error when blob storage fails', async () => {
        blobClient.download.mockRejectedValue(new Error('network down'));

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(503);
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });

    it('serves the placeholder and captures an error once when blob storage is not configured', async () => {
        (azureCache.getContainerClient as Mock).mockImplementation(() => {
            throw new Error(
                'Missing required Azure secret: STORAGE_CLIENT_ID.',
            );
        });

        const first = await request(mockApp).get(testRoute);
        const second = await request(mockApp).get(testRoute);

        expect(first.status).toBe(200);
        expect(first.headers['content-type']).toBe('image/png');
        expect(first.body).toEqual(PLACEHOLDER_BADGE_PNG);
        expect(second.status).toBe(200);
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });
});
