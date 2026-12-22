/** An authoring mistake, with the line it is on and how to fix it. The CLI prints the message as is. */
export class DSLError extends Error {
  constructor(line, message, hint = 'Check the YAML field names and quote strings containing colons.') {
    super(`Line ${line}: ${message} Fix: ${hint}`);
    this.name = 'DSLError';
    this.line = line;
  }
}
