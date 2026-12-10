import type { FailureReason, Status } from '../../core/types';

// `refunded` is left out until refunds exist. FedaPay documents no failure codes.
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
