/** A problem the person running the command can fix; the CLI prints its message and exits with 1. */
export class SdsError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'SdsError';
  }
}
