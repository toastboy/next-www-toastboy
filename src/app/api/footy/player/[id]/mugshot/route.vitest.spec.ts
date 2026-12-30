import { NextRequest } from 'next/server';
import { Readable } from 'stream';
import request from 'supertest';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

vi.mock('@/lib/azure');
vi.mock('@/lib/missingBlobWarning');
vi.mock('@/lib/observability/sentry');
vi.mock('services/Player');

import { GET } from '@/app/api/footy/player/[id]/mugshot/route';
import { PLACEHOLDER_MUGSHOT_PNG } from '@/assets/placeholders';
import azureCache from '@/lib/azure';
import { warnMissingBlobOnce } from '@/lib/missingBlobWarning';
import { captureUnexpectedError } from '@/lib/observability/sentry';
import playerService from '@/services/Player';
import { createMockApp, imageResponseHandler } from '@/tests/lib/api/common';
import { defaultPlayer } from '@/tests/mocks/data/player';
import { loadBinaryFixture } from '@/tests/shared/fixtures';

const testRoute = '/api/footy/player/1/mugshot';
const mockApp = createMockApp(
    GET,
    { path: testRoute, params: Promise.resolve({ id: '1' }) },
    imageResponseHandler,
);
const containerClient = azureCache.getContainerClient('mugshots');
const getBlobClient = containerClient.getBlobClient as Mock;
const blobNotFound = Object.assign(new Error('BlobNotFound'), {
    statusCode: 404,
});

type Download = () => Promise<unknown>;

/**
 * Makes `getBlobClient(key)` return a client whose `download` is the matching
 * entry in `downloads`; any key not listed behaves as a missing blob.
 */
const stubBlobs = (downloads: Record<string, Download>) => {
    getBlobClient.mockImplementation((key: string) => ({
        download: vi.fn(downloads[key] ?? (() => Promise.reject(blobNotFound))),
    }));
};

const body = (buffer: Buffer, contentType?: string): Download => {
    return () =>
        Promise.resolve({
            readableStreamBody: Readable.from([buffer]),
            contentType,
        });
};

describe('player mugshot API route', () => {
    const photo = loadBinaryFixture('mocks/data/mugshot.png');
    const fallback = loadBinaryFixture('mocks/data/football.png');

    beforeEach(() => {
        vi.clearAllMocks();
        (playerService.getById as Mock).mockResolvedValue(defaultPlayer);
        (playerService.getLogin as Mock).mockResolvedValue('gazza');
    });

    it("returns the player's own photo with its reported content type", async () => {
        stubBlobs({
            'gazza.jpg': body(photo, 'image/jpeg'),
            'manofmystery.jpg': body(fallback),
        });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/jpeg');
        expect(response.body).toEqual(photo);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });

    it('defaults to image/jpeg when the blob reports no image content type', async () => {
        stubBlobs({ 'gazza.jpg': body(photo, 'application/octet-stream') });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/jpeg');
    });

    it('falls back to manofmystery.jpg silently when the player has no photo', async () => {
        stubBlobs({ 'manofmystery.jpg': body(fallback, 'image/jpeg') });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(fallback);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
        expect(captureUnexpectedError).not.toHaveBeenCalled();
    });

    it('serves the bundled placeholder when even manofmystery.jpg is missing', async () => {
        stubBlobs({});

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.body).toEqual(PLACEHOLDER_MUGSHOT_PNG);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });

    it('goes straight to manofmystery.jpg for an anonymous player', async () => {
        (playerService.getById as Mock).mockResolvedValue({
            ...defaultPlayer,
            anonymous: true,
        });
        stubBlobs({
            'gazza.jpg': body(photo),
            'manofmystery.jpg': body(fallback, 'image/jpeg'),
        });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(fallback);
        expect(getBlobClient).toHaveBeenCalledTimes(1);
        expect(getBlobClient).toHaveBeenCalledWith('manofmystery.jpg');
        expect(playerService.getLogin).not.toHaveBeenCalled();
    });

    it('goes straight to manofmystery.jpg when the player has no login', async () => {
        (playerService.getLogin as Mock).mockResolvedValue(null);
        stubBlobs({ 'manofmystery.jpg': body(fallback, 'image/jpeg') });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(fallback);
        expect(getBlobClient).toHaveBeenCalledTimes(1);
        expect(getBlobClient).toHaveBeenCalledWith('manofmystery.jpg');
    });

    it('returns 404 if the player does not exist', async () => {
        (playerService.getById as Mock).mockResolvedValue(null);

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(404);
    });

    it('returns 404 for a non-numeric player ID', async () => {
        const response = await GET(
            new NextRequest('http://localhost/api/footy/player/abc/mugshot'),
            { params: Promise.resolve({ id: 'abc' }) },
        );

        expect(response.status).toBe(404);
    });

    it('returns 503 and captures an error when the download has no body', async () => {
        stubBlobs({ 'gazza.jpg': () => Promise.resolve({}) });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(503);
        expect(response.text).toBe(
            'Error: A required service is currently unavailable.',
        );
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
    });

    it('returns 503 and captures an error when blob storage fails', async () => {
        stubBlobs({
            'gazza.jpg': () => Promise.reject(new Error('network down')),
        });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(503);
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
    });

    it('returns 503 when the fallback blob fetch fails for a non-404 reason', async () => {
        stubBlobs({
            'manofmystery.jpg': () => Promise.reject(new Error('timeout')),
        });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(503);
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
        expect(first.body).toEqual(PLACEHOLDER_MUGSHOT_PNG);
        expect(second.status).toBe(200);
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });
});
