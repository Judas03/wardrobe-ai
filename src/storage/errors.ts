import type { RepositoryError } from '../domain/index.js';

/**
 * Internal error used to abort a Dexie transaction with a typed domain error.
 */
export class DomainAbortError extends Error {
  readonly repoError: RepositoryError;

  constructor(repoError: RepositoryError) {
    super(repoError.code);
    this.name = 'DomainAbortError';
    this.repoError = repoError;
  }
}

const UNAVAILABLE_NAMES = new Set([
  'MissingAPIError',
  'DatabaseClosedError',
  'OpenFailedError',
  'SecurityError',
  'InvalidStateError',
  'VersionError',
]);

function extractErrorNames(err: unknown): string[] {
  const names: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const record = current as { name?: unknown; inner?: unknown; cause?: unknown };
    if (typeof record.name === 'string') {
      names.push(record.name);
    }
    current = record.inner ?? record.cause;
  }
  return names;
}

function findDomainAbort(err: unknown): DomainAbortError | null {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    if (current instanceof DomainAbortError) {
      return current;
    }
    const record = current as { inner?: unknown; cause?: unknown };
    current = record.inner ?? record.cause;
  }
  return null;
}

/**
 * Maps IndexedDB/Dexie failures to sanitized contract RepositoryError codes.
 * Never exposes raw exception messages, Blob payloads, or private text.
 */
export function mapStorageError(err: unknown): RepositoryError {
  const domainError = findDomainAbort(err);
  if (domainError) {
    return domainError.repoError;
  }

  const names = extractErrorNames(err);
  if (names.includes('QuotaExceededError')) {
    return { code: 'QUOTA_EXCEEDED' };
  }
  if (names.some(name => UNAVAILABLE_NAMES.has(name))) {
    return { code: 'STORAGE_UNAVAILABLE' };
  }
  return { code: 'TRANSACTION_FAILED' };
}
