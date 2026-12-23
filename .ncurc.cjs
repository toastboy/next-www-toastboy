// Packages held on their current major until their dependants catch up.
const heldToMinor = new Set([
    // typescript-eslint's peer range is <6.1.0 and TS 7 has no importable compiler API.
    'typescript',
    // msw-storybook-addon declares a peer dependency of msw ^2.
    'msw',
]);

module.exports = {
    target: (name) => (heldToMinor.has(name) ? 'minor' : 'latest'),
};
