import WORK from 'injected:work'

/** Notes what a page has set for later. It runs before every other script, so that it hears of what those do. */
export const workScript = `(() => {${WORK}})()`
