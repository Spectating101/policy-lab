import '@testing-library/jest-dom';
import { configure } from '@testing-library/react';

// findBy*/waitFor give up after 1 s by default. Under load the workspaces take longer to settle,
// which failed CompareWorkspace and ReceiptsWorkspace in the pre-push gate while passing alone.
// A longer wait changes no assertion; it only stops a slow machine from failing a correct page.
configure({ asyncUtilTimeout: 10_000 });

// React Flow uses native ResizeObserver in browsers. jsdom does not provide it.
// Mock only the observer in tests; production still uses the real browser API.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
