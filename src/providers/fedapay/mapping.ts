import type { FailureReason, Status } from '../../core/types';

/**
 * Returns undefined for a status that has no meaning for a collect yet, such as `refunded`
 * (refunds come with v1.1), or that FedaPay does not document.
 *
 * FedaPay documents no failure codes (only `NO_ERROR`), so reasons are mostly `unknown`.
 */
export function mapStatus(
  status: unknown,
): { status: Status; failureReason?: FailureReason } | undefined {
  switch (status) {
    case 'pending':
      return { status: 'pending' };
    case 'approved':
    case 'transferred':
      return { status: 'successful' };
    case 'declined':
      return { status: 'failed', failureReason: 'unknown' };
    case 'canceled':
      return { status: 'cancelled', failureReason: 'unknown' };
    case 'expired':
      return { status: 'expired', failureReason: 'timeout' };
    default:
      return undefined;
  }
}
