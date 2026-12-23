/** Shortens a Stellar address for display. This package does nothing else. */
export const shortAddress = (address) => `${address.slice(0, 4)}...${address.slice(-4)}`;
