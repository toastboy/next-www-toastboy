import { Readable } from 'stream';
import request from 'supertest';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

vi.mock('@/lib/azure');
vi.mock('@/lib/missingBlobWarning');
vi.mock('@/lib/observability/sentry');
vi.mock('services/Country');

import { GET } from '@/app/api/footy/country/[fifaCode]/flag/route';
import { PLACEHOLDER_FLAG_PNG } from '@/assets/placeholders';
import azureCache from '@/lib/azure';
import { warnMissingBlobOnce } from '@/lib/missingBlobWarning';
import { captureUnexpectedError } from '@/lib/observability/sentry';
import countryService from '@/services/Country';
import { createMockApp, imageResponseHandler } from '@/tests/lib/api/common';
import { defaultCountry } from '@/tests/mocks/data/country';
import { loadBinaryFixture } from '@/tests/shared/fixtures';

const testRoute = '/api/footy/country/NOR/flag';
const mockApp = createMockApp(
    GET,
    { path: testRoute, params: Promise.resolve({ fifaCode: 'NOR' }) },
    imageResponseHandler,
);
const containerClient = azureCache.getContainerClient('countries');
const blobClient = containerClient.getBlobClient('NOR.png') as unknown as {
    download: Mock;
};
const blobNotFound = Object.assign(new Error('BlobNotFound'), {
    statusCode: 404,
});

describe('country flag API route', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (countryService.get as Mock).mockResolvedValue(defaultCountry);
    });

    it('returns the flag PNG when the blob exists', async () => {
        const mockBuffer = loadBinaryFixture('mocks/data/football.png');
        blobClient.download.mockResolvedValue({
            readableStreamBody: Readable.from([mockBuffer]),
            contentType: 'image/png',
        });

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.body).toEqual(mockBuffer);
        expect(containerClient.getBlobClient).toHaveBeenCalledWith('NOR.png');
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });

    it('returns 404 for a country that does not exist', async () => {
        (countryService.get as Mock).mockResolvedValue(null);

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(404);
        expect(blobClient.download).not.toHaveBeenCalled();
    });

    it('upper-cases the FIFA code before lookup', async () => {
        const mockBuffer = loadBinaryFixture('mocks/data/football.png');
        blobClient.download.mockResolvedValue({
            readableStreamBody: Readable.from([mockBuffer]),
        });

        const response = await GET(
            new Request('http://localhost/api/footy/country/nor/flag') as never,
            { params: Promise.resolve({ fifaCode: 'nor' }) },
        );

        expect(response.status).toBe(200);
        expect(countryService.get).toHaveBeenCalledWith('NOR');
    });

    it('serves the bundled placeholder and warns when the flag blob is missing', async () => {
        blobClient.download.mockRejectedValue(blobNotFound);

        const response = await request(mockApp).get(testRoute);

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.body).toEqual(PLACEHOLDER_FLAG_PNG);
        expect(warnMissingBlobOnce).toHaveBeenCalledWith('country-flag', 'NOR');
    });

    it('returns 503 and captures an error when the flag download does not return a body', async () => {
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
        expect(first.body).toEqual(PLACEHOLDER_FLAG_PNG);
        expect(second.status).toBe(200);
        expect(captureUnexpectedError).toHaveBeenCalledTimes(1);
        expect(warnMissingBlobOnce).not.toHaveBeenCalled();
    });
});
