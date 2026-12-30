import { NextResponse } from 'next/server';

import { normalizeUnknownError, toHttpErrorResponse } from '@/lib/errors';
import { captureUnexpectedError } from '@/lib/observability/sentry';

/**
 * Handles a GET request by invoking a service function and building a response.
 *
 * @template T - The type of the data returned by the service function.
 * @param serviceFunction - A function that processes the request parameters and returns a Promise
 *                          resolving to the data of type `T` or `null` if no data is found.
 * @param params - An object containing the request parameters as key-value pairs.
 * @param buildResponse - An optional function to build the response from the data. Defaults to `buildJsonResponse`.
 * @returns A Promise that resolves to a `NextResponse` object. If the service function returns `null`,
 *          a 404 response is returned. Otherwise, the response is built using the `buildResponse` function.
 */
export async function handleGET<T, S = T>(
    serviceFunction: ({
        params,
    }: {
        params: Record<string, string>;
    }) => Promise<T | null>,
    { params }: { params: Record<string, string> },
    hooks?: {
        sanitize?: (data: T) => Promise<S>;
        buildResponse?: (data: S) => Promise<NextResponse>;
    },
): Promise<NextResponse> {
    try {
        // If no sanitize hook provided, pass data through (cast via unknown to satisfy TS when S != T)
        const sanitize: (data: T) => Promise<S> =
            hooks?.sanitize ??
            (async (data: T) => await Promise.resolve(data as unknown as S));
        const buildResponse: (data: S) => Promise<NextResponse> =
            hooks?.buildResponse ?? buildJsonResponse;

        const data = await serviceFunction({ params });

        if (data == null) return new NextResponse('Not Found', { status: 404 });

        const sanitizedData: S = await sanitize(data);

        if (sanitizedData == null)
            return new NextResponse('Not Found', { status: 404 });

        return buildResponse(sanitizedData);
    } catch (error) {
        const normalizedError = normalizeUnknownError(error);
        captureUnexpectedError(normalizedError, {
            layer: 'route',
            action: 'handleGET',
            extra: {
                params,
            },
        });
        const { status, message } = toHttpErrorResponse(normalizedError);

        return new NextResponse(`Error: ${message}`, {
            status,
            headers: {
                'Content-Type': 'text/plain',
            },
        });
    }
}

/**
 * Builds a JSON response with the provided data.
 *
 * @template T - The type of the data to include in the response.
 * @param data - The data to be serialized into JSON and included in the response body.
 * @returns A promise that resolves to a `NextResponse` object with the serialized JSON data,
 *          a status code of 200, and a `Content-Type` header set to `application/json`.
 */
async function buildJsonResponse<T>(data: T): Promise<NextResponse> {
    return Promise.resolve(
        NextResponse.json(data, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        }),
    );
}

/**
 * Builds a JSON error response for HTTP requests.
 *
 * Converts an error object into a standardized HTTP error response with
 * appropriate status code and JSON body containing the error message.
 *
 * @param error - The error object to convert. Can be any type.
 * @param fallbackMessage - The message to use if the error cannot be converted
 * to an HTTP response. Defaults to 'Internal Server Error'.
 * @returns A promise that resolves to a NextResponse with JSON-formatted error
 * details.
 */
export async function buildJsonErrorResponse(
    error: unknown,
    fallbackMessage = 'Internal Server Error',
): Promise<NextResponse> {
    const { status, message } = toHttpErrorResponse(error, fallbackMessage);

    return Promise.resolve(
        NextResponse.json(
            { message },
            {
                status,
                headers: { 'Content-Type': 'application/json' },
            },
        ),
    );
}

/**
 * Builds an image response from raw bytes.
 *
 * @param image - The image bytes and the MIME type to serve them with.
 * @returns A promise that resolves to a `NextResponse` with status 200 and the
 *          image's `Content-Type` header.
 */
export async function buildImageResponse(image: {
    data: Buffer;
    contentType: string;
}): Promise<NextResponse> {
    return Promise.resolve(
        new NextResponse(new Uint8Array(image.data), {
            status: 200,
            headers: { 'Content-Type': image.contentType },
        }),
    );
}
