import {
  createClient,
  InvalidAmountError,
  InvalidPhoneError,
  InvalidRequestError,
  InvalidSignatureError,
  type PaymomoClient,
  ProviderUnavailableError,
  type Transaction,
  TransactionNotFoundError,
} from 'paymomo';
import { fedapay } from 'paymomo/fedapay';
import { mtn } from 'paymomo/mtn';

let client: PaymomoClient | undefined;

/** The provider is chosen by configuration: the rest of the code does not change. */
export function momo(): PaymomoClient {
  const env = process.env;
  client ??= createClient({
    provider:
      env.PROVIDER === 'mtn'
        ? mtn({
            subscriptionKey: env.MTN_SUBSCRIPTION_KEY ?? '',
            apiUser: env.MTN_API_USER ?? '',
            apiKey: env.MTN_API_KEY ?? '',
            env: 'sandbox',
          })
        : fedapay({
            secretKey: env.FEDAPAY_SECRET_KEY ?? '',
            webhookSecret: env.FEDAPAY_WEBHOOK_SECRET ?? '',
            env: 'sandbox',
          }),
  });
  return client;
}

/** What is safe to send to a browser: no phone number, no raw provider payload. */
export function publicView({ id, reference, status, failureReason }: Transaction) {
  return { id, reference, status, failureReason };
}

/** HTTP status to answer when a paymomo call throws. */
export function httpStatus(error: unknown): number {
  if (
    error instanceof InvalidAmountError ||
    error instanceof InvalidPhoneError ||
    error instanceof InvalidRequestError
  ) {
    return 400;
  }
  if (error instanceof InvalidSignatureError) return 401;
  if (error instanceof TransactionNotFoundError) return 404;
  // The provider retries a webhook that was not answered with a 2xx.
  if (error instanceof ProviderUnavailableError) return 503;
  return 500;
}
