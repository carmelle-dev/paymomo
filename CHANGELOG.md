# paymomo

## 0.1.0

### Minor Changes

- 0a29e9e: Add the core types (`Transaction`, `Status`, `PaymentProvider`…) and typed errors.
- 8f6e6f2: Add `createClient()`, which validates inputs before calling the provider, and `InvalidRequestError`.
- b9a233e: Add the `fedapay()` provider with `collect()` and `getStatus()`, and the optional `operator` input (`'mtn'` by default, also `'moov'` and `'celtiis'`).
- 07627f4: Add `parseWebhook()` to the `fedapay()` provider, with signature verification.
- 061761a: Add the `mtn()` provider with `collect()` and `getStatus()`. `Transaction.createdAt` is now optional.
- 94e49e9: Add `createSandboxCredentials()` in `paymomo/mtn`.
- f22962f: Add `parseWebhook()` to the `mtn()` provider. The status is always re-checked through the MTN API.

### Patch Changes

- 6d0aa04: Never send a second FedaPay payment request, add `referenceNamespace` to `mtn()`, renew a revoked MTN token, reject empty amounts and throw typed errors on malformed calls.
