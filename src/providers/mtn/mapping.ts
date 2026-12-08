import type { FailureReason, Status } from '../../core/types';

const FAILURE_REASONS: Record<string, FailureReason> = {
  NOT_ENOUGH_FUNDS: 'insufficient_funds',
  APPROVAL_REJECTED: 'payer_rejected',
  PAYER_LIMIT_REACHED: 'limit_reached',
  PAYEE_NOT_FOUND: 'invalid_phone',
  PAYER_NOT_FOUND: 'invalid_phone',
  EXPIRED: 'timeout',
  INTERNAL_PROCESSING_ERROR: 'provider_error',
};

/**
 * Rule 10: the status is read first, the reason only matters for a failure.
 * Returns undefined for a status MTN does not document.
 */
export function mapStatus(
  status: unknown,
  reason: unknown,
): { status: Status; failureReason?: FailureReason } | undefined {
  if (status === 'PENDING') return { status: 'pending' };
  if (status === 'SUCCESSFUL') return { status: 'successful' };
  if (status !== 'FAILED') return undefined;

  // MTN sends the reason either as a string or as { code, message }.
  const code = typeof reason === 'object' && reason ? (reason as { code?: unknown }).code : reason;
  const failureReason =
    typeof code === 'string' && Object.hasOwn(FAILURE_REASONS, code)
      ? (FAILURE_REASONS[code] as FailureReason)
      : 'unknown';

  if (code === 'APPROVAL_REJECTED') return { status: 'cancelled', failureReason };
  if (code === 'EXPIRED') return { status: 'expired', failureReason };
  return { status: 'failed', failureReason };
}
