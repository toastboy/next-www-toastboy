import 'server-only';

import type { ContainerClient } from '@azure/storage-blob';
import debug from 'debug';

import azureCache from '@/lib/azure';
import { ExternalServiceError } from '@/lib/errors';
import { captureUnexpectedError } from '@/lib/observability/sentry';
import { streamToBuffer } from '@/lib/stream';

const log = debug('footy:api');

/**
 * Whether this process has already reported blob storage as unconfigured, so a
 * page full of `<img>` tags raises one error event rather than one per request.
 */
let reportedStorageNotConfigured = false;

/**
 * Image bytes plus the MIME type to serve them with.
 */
export interface ImageResult {
    data: Buffer;
    contentType: string;
}

/**
 * Options for {@link fetchBlobOrFallback}.
 */
interface FetchBlobOrFallbackOptions {
    /**
     * Blob key tried first. Omit to go straight to the fallback (for example an
     * anonymous player, who deliberately has no photo).
     */
    key?: string;
    /**
     * Blob key in the same container to use when `key` is absent.
     */
    fallbackKey?: string;
    /**
     * Last-resort image bundled with the app, served when neither blob exists.
     */
    bundledFallback: Buffer;
    /**
     * MIME type of the bundled fallback.
     */
    bundledContentType: string;
    /**
     * MIME type used for blobs that do not report an `image/*` content type.
     */
    defaultContentType: string;
    /**
     * Called when `key` was requested but no such blob exists (the backend is
     * healthy). Not called when `key` is omitted.
     */
    onFallback?: () => void;
    /**
     * Structured context attached to errors raised for storage failures.
     */
    details?: Record<string, unknown>;
}

/**
 * Whether an error is an Azure "blob not found" response.
 */
const isBlobNotFound = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    (error as { statusCode?: unknown }).statusCode === 404;

/**
 * Downloads one blob, distinguishing "absent" from "storage unavailable".
 *
 * @returns The image, or `null` when the blob does not exist.
 * @throws {ExternalServiceError} For any other failure (network, auth, 5xx,
 * empty body).
 */
async function downloadBlob(
    containerClient: ContainerClient,
    key: string,
    defaultContentType: string,
    details: Record<string, unknown> | undefined,
): Promise<ImageResult | null> {
    try {
        const response = await containerClient.getBlobClient(key).download(0);
        if (!response.readableStreamBody) {
            throw new ExternalServiceError('Image body download failed.', {
                details: { ...details, key },
            });
        }
        const data = await streamToBuffer(response.readableStreamBody);
        const reported = response.contentType;
        return {
            data,
            contentType: reported?.startsWith('image/')
                ? reported
                : defaultContentType,
        };
    } catch (error) {
        if (isBlobNotFound(error)) return null;
        if (error instanceof ExternalServiceError) throw error;
        throw new ExternalServiceError('Blob storage request failed.', {
            cause: error,
            details: { ...details, key },
        });
    }
}

/**
 * Fetches an image from blob storage, degrading gracefully when it is absent.
 *
 * Resolution order: `key`, then `fallbackKey`, then the bundled placeholder.
 * A missing blob never fails the request, and neither does storage that is not
 * configured (credentials absent): both serve the placeholder, the latter with
 * a once-per-process error-level capture. A configured but unreachable backend
 * (network error, auth failure, 5xx, empty body) throws an
 * {@link ExternalServiceError} (HTTP 503, captured at error level).
 *
 * @param containerName Blob container to read from.
 * @param options Keys, placeholder and callbacks; see
 * {@link FetchBlobOrFallbackOptions}.
 * @returns The image to serve. Never `null`.
 * @throws {ExternalServiceError} When storage is configured but unreachable.
 */
export async function fetchBlobOrFallback(
    containerName: string,
    options: FetchBlobOrFallbackOptions,
): Promise<ImageResult> {
    let containerClient: ContainerClient;
    try {
        containerClient = azureCache.getContainerClient(containerName);
    } catch (error) {
        // Building the client only reads credentials (no network), so a failure
        // here means storage is not configured, as in PR CI and local setups
        // without secrets. Serve the placeholder so pages and link checks keep
        // working, but report it at error level once per process so a broken
        // production configuration is still loud.
        if (!reportedStorageNotConfigured) {
            reportedStorageNotConfigured = true;
            captureUnexpectedError(error, {
                layer: 'route',
                action: 'blob-storage-not-configured',
                extra: { ...options.details, containerName },
            });
        }
        log(`Blob storage not configured; serving placeholder`);
        return {
            data: options.bundledFallback,
            contentType: options.bundledContentType,
        };
    }

    const { key, fallbackKey, defaultContentType, details } = options;

    if (key) {
        const found = await downloadBlob(
            containerClient,
            key,
            defaultContentType,
            details,
        );
        if (found) return found;
        log(`Blob ${containerName}/${key} not found; using fallback`);
        options.onFallback?.();
    }

    if (fallbackKey && fallbackKey !== key) {
        const found = await downloadBlob(
            containerClient,
            fallbackKey,
            defaultContentType,
            details,
        );
        if (found) return found;
        log(
            `Fallback blob ${containerName}/${fallbackKey} not found; using bundled placeholder`,
        );
    }

    return {
        data: options.bundledFallback,
        contentType: options.bundledContentType,
    };
}
