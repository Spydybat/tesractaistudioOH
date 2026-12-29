const CREDENTIALS_IN_URL = /\b((?:postgres|postgresql):\/\/)[^\s/@]+@/gi;
const PASSWORD_ASSIGNMENT = /\b(password|pwd|passwd)\s*=\s*[^\s;&,)]+/gi;

/**
 * Removes credentials from text destined for logs. PostgreSQL errors may echo
 * the connection URL or a `password=` fragment, so both are masked while the
 * host and error code stay readable for operations.
 */
export function redactSecrets(input: unknown): string {
  const text = input instanceof Error ? input.message : String(input ?? '');
  return text
    .replace(CREDENTIALS_IN_URL, '$1***@')
    .replace(PASSWORD_ASSIGNMENT, '$1=***');
}
