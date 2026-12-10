# MTN MoMo

This talks to the MTN Collection API directly.

::: warning
Tested against a mocked API only, not yet against the MTN sandbox.
:::

```ts
import { mtn } from 'paymomo/mtn';

const provider = mtn({
  subscriptionKey: process.env.MTN_SUBSCRIPTION_KEY!,
  apiUser: process.env.MTN_API_USER!,
  apiKey: process.env.MTN_API_KEY!,
  env: 'sandbox',
});
```

## Sandbox credentials

Subscribe to the **Collection** product on the MTN developer portal, then:

```ts
import { createSandboxCredentials } from 'paymomo/mtn';

const { apiUser, apiKey } = await createSandboxCredentials({
  subscriptionKey: process.env.MTN_SUBSCRIPTION_KEY!,
  callbackHost: 'example.com',
});
```

The sandbox only accepts EUR: XOF and XAF amounts are sent, and returned, as EUR.

## Production

MTN gives you the credentials and your `targetEnvironment`, which is required. Hosts vary:
use `baseUrl` if yours is not `https://proxy.momoapi.mtn.com`.

## Changing the API user

Transaction ids are derived from your `reference` and `apiUser`, which is how a retry does not
charge twice. Before changing `apiUser`, set `referenceNamespace` to the old value:

```ts
mtn({ ...keys, apiUser: newApiUser, referenceNamespace: oldApiUser, env: 'production' });
```

## Callbacks

Pass `callbackUrl` to `collect()`, on the domain declared as `callbackHost`.

- MTN does not sign callbacks, so `event.signatureVerified` is `false`.
- It may use `POST` or `PUT`: accept both.
- It sends a callback once, without retrying. Also check pending payments with `getStatus()`.
