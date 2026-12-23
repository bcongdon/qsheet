import type { AddressInfo } from 'node:net';

/** The port a listening server is on. `address()` only returns a string for a pipe, which tests don't use. */
export function portOf(server: { address(): AddressInfo | string | null }): number {
  return (server.address() as AddressInfo).port;
}
