# paymomo

[![npm](https://img.shields.io/npm/v/paymomo)](https://www.npmjs.com/package/paymomo)
[![CI](https://github.com/carmelle-dev/paymomo/actions/workflows/ci.yml/badge.svg)](https://github.com/carmelle-dev/paymomo/actions/workflows/ci.yml)
[![Licence : MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen)

**Une seule API TypeScript pour encaisser par Mobile Money, quel que soit le fournisseur.**
Pour les développeurs d'Afrique de l'Ouest, à commencer par le Bénin.

[English](README.md) · Français · [Documentation (en anglais)](https://carmelle-dev.github.io/paymomo/)

- **Changez de fournisseur** en modifiant la ligne du fournisseur, pas votre code.
- **Mêmes statuts et mêmes erreurs** avec MTN MoMo et FedaPay.
- **Sûr par défaut :** pas de double débit en cas de relance, webhooks toujours revérifiés.
- **Aucune dépendance à l'exécution.** Typé, en ESM et CommonJS.

> **Première version (0.x).** L'API peut encore changer. Les paiements et webhooks FedaPay sont
> testés dans la sandbox FedaPay, MTN uniquement sur une API simulée. Faites un petit paiement
> réel avant la mise en production.

## Fournisseurs

|                    | MTN MoMo (direct)         | FedaPay                                                        |
| ------------------ | ------------------------- | -------------------------------------------------------------- |
| Import             | `paymomo/mtn`             | `paymomo/fedapay`                                              |
| Paiement et statut | ✅                        | ✅                                                             |
| Webhooks           | ✅ non signés             | ✅ signés                                                      |
| Opérateurs         | MTN                       | MTN, Moov et Celtiis (Bénin), MTN (Côte d'Ivoire), Moov (Togo) |
| Devises            | XOF, XAF (EUR en sandbox) | XOF                                                            |
| Testé sur          | API simulée               | Sandbox                                                        |

Les décaissements, les remboursements et d'autres fournisseurs (Orange Money, Wave) sont
prévus après la version 1.0.

## Installation

Node.js 22+ est requis.

```bash
npm install paymomo
```

## Démarrage rapide

```ts
import { createClient } from 'paymomo';
import { fedapay } from 'paymomo/fedapay';

const momo = createClient({
  provider: fedapay({ secretKey: process.env.FEDAPAY_SECRET_KEY!, env: 'sandbox' }),
});

// 1. Demander le paiement
const tx = await momo.collect({
  amount: 100,
  currency: 'XOF',
  phone: '0164000001', // numéro de la sandbox FedaPay qui réussit
  reference: `CMD-${Date.now()}`, // unique par paiement : utilisez votre numéro de commande
});
console.log(tx.status); // 'pending' : le client valide sur son téléphone

// 2. Suivre le paiement, par interrogation ou par webhook
const latest = await momo.getStatus(tx.id);
console.log(latest.status);
```

Pour passer par MTN en direct, changez le fournisseur :

```ts
import { mtn } from 'paymomo/mtn';

const momo = createClient({
  provider: mtn({ subscriptionKey, apiUser, apiKey, env: 'sandbox' }),
});
```

## Transactions

| `status`     | Signification                |
| ------------ | ---------------------------- |
| `pending`    | En attente du client         |
| `successful` | Payé                         |
| `failed`     | Refusé, voir `failureReason` |
| `cancelled`  | Annulé ou rejeté             |
| `expired`    | Non validé à temps           |

`failureReason` vaut `insufficient_funds`, `payer_rejected`, `limit_reached`, `invalid_phone`,
`timeout`, `provider_error` ou `unknown`. FedaPay ne documente aucun code d'échec : ses échecs
sont donc le plus souvent `unknown`.

Une transaction contient aussi `id`, `reference`, `provider`, `amount`, `currency`, `phone`,
`createdAt`, `providerTransactionId` (si le fournisseur en donne un) et `raw`.

- `collect()` renvoie toujours `pending`.
- Rappeler `collect()` avec la même `reference` ne débite pas deux fois.
- Les montants sont des entiers positifs, jamais arrondis.
- Les numéros sont convertis au format E.164. Les numéros béninois à 10 chiffres (`01…`) sont
  acceptés.
- paymomo ne stocke rien : gardez `tx.id` et le nom du fournisseur dans votre base.

## Webhooks

`parseWebhook()` exige le corps **brut** de la requête : un JSON déjà analysé est refusé. Avec
Express :

```ts
app.all('/webhooks/momo', express.raw({ type: '*/*' }), async (req, res) => {
  const event = await momo.parseWebhook({ body: req.body, headers: req.headers });
  if (event.transaction.status === 'successful') {
    // valider la commande event.transaction.reference (une seule fois)
  }
  res.sendStatus(200);
});
```

paymomo ne se fie jamais au contenu reçu : il relit le statut auprès du fournisseur. Un webhook
peut arriver plusieurs fois : votre traitement doit le supporter.

`event.raw` est le contenu envoyé par le fournisseur : il peut contenir des données du client
et, avec FedaPay, les informations de votre compte. Ne l'écrivez pas dans les logs.

## Guides par fournisseur

### FedaPay

- Passez `operator: 'mtn' | 'moov' | 'celtiis'` à `collect()`. La valeur par défaut est `'mtn'` :
  les clients Moov ont besoin de `'moov'`, les clients Celtiis de `'celtiis'`.
- La demande de paiement arrive directement sur le téléphone, sans page de paiement.
- Les webhooks se configurent dans le tableau de bord FedaPay, pas avec `callbackUrl`.
  Abonnez-vous aux seuls événements de transaction et passez le secret :
  `fedapay({ secretKey, webhookSecret, env })`. Une signature de plus de 5 minutes est refusée.
- En sandbox, le paiement est simulé : `0164000001` et `0166000001` réussissent, les autres
  numéros échouent. Les modes opérateur ne sont pas encore vérifiés en production.
- Une transaction `refunded` n'est pas encore gérée.

### MTN MoMo

- Créez vos identifiants sandbox avec la clé d'abonnement du produit **Collection** :

  ```ts
  import { createSandboxCredentials } from 'paymomo/mtn';

  const { apiUser, apiKey } = await createSandboxCredentials({
    subscriptionKey: process.env.MTN_SUBSCRIPTION_KEY!,
    callbackHost: 'example.com',
  });
  ```

- La sandbox MTN n'accepte que l'EUR : les montants en XOF et XAF sont envoyés, et renvoyés,
  en EUR.
- En production, passez aussi `targetEnvironment`, la valeur que MTN vous donne pour votre
  pays. Les adresses MTN varient : `baseUrl` remplace celle par défaut.
- Les identifiants de transaction sont calculés à partir de votre `reference` et de `apiUser`.
  Avant de changer `apiUser`, mettez l'ancienne valeur dans `referenceNamespace`, sinon
  d'anciennes références pourraient être débitées à nouveau.
- Passez `callbackUrl` à `collect()`. Son domaine doit être le `callbackHost` de votre
  utilisateur d'API.
- MTN ne signe pas ses callbacks (`event.signatureVerified` vaut `false`) et peut utiliser
  POST ou PUT.
- MTN envoie un callback une seule fois, sans réessayer : interrogez aussi les paiements en
  attente avec `getStatus()`.

## Exemples

Des projets prêts à lancer, avec une route de paiement, une de statut et une de webhook :
[Express](examples/express), [Fastify](examples/fastify) et [Next.js](examples/nextjs).

## Erreurs

Toutes les erreurs héritent de `PaymomoError` et portent un `code` stable.

| Erreur                     | `code`                  |
| -------------------------- | ----------------------- |
| `InvalidAmountError`       | `invalid_amount`        |
| `InvalidPhoneError`        | `invalid_phone`         |
| `InvalidRequestError`      | `invalid_request`       |
| `AuthenticationError`      | `authentication_failed` |
| `InvalidSignatureError`    | `invalid_signature`     |
| `ProviderUnavailableError` | `provider_unavailable`  |
| `TransactionNotFoundError` | `transaction_not_found` |

Les messages d'erreur ne contiennent jamais de clé, de token ni de numéro complet. paymomo ne
relance jamais une requête de lui-même.

## Contribuer

Voir [CONTRIBUTING.md](CONTRIBUTING.md) et le [code de conduite](CODE_OF_CONDUCT.md).

## Licence

[MIT](LICENSE)
