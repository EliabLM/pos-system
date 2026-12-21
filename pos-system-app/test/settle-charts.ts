import { afterEach } from '@jest/globals';

const ANIMATION_MS = 600;

export function settleChartsAfterEach() {
  afterEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, ANIMATION_MS));
  });
}
