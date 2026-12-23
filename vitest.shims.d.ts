/// <reference types="@vitest/browser-playwright" />
import 'vitest';

declare module 'vitest' {
    // @vitest/browser's matcher typings narrow toHaveTextContent to
    // string | number, but the jest-dom matcher used by the jsdom component
    // tests also accepts a RegExp.
    // Declaration merging requires the same type parameters as vitest's own.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface Assertion<R, T> {
        toHaveTextContent(
            text: string | number | RegExp,
            options?: { normalizeWhitespace: boolean },
        ): R;
    }
}
