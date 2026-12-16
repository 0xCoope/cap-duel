// Everything the worker takes from the Solana libraries. Loaded when it is first needed (see solana() in
// identity.mjs): setting the libraries up was about a sixth of the worker's start-up (0.7 of 4.6 ms on a Mac,
// 16 Dec), an idle server starts up again for its next request, and only sign-in and the checks on mainnet
// use them.
export { createSolanaRpc, getAddressEncoder, getBase64Encoder, isAddress } from '@solana/kit';
export { decodeNameRecordHeader, getSkrNameAddress, resolveSkrDomain, SKR_PARENT } from '@solana-mobile/skr-domain';
export { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token';
