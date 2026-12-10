# Contributing to paymomo

Thanks for helping! paymomo is one TypeScript API for Mobile Money payments.
Issues and pull requests are welcome in English or French.

## Setup

You need Node.js 22.18+ (or 24.11+, or 26+) and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/carmelle-dev/paymomo.git
cd paymomo
pnpm install
```

| Command          | What it does                              |
| ---------------- | ----------------------------------------- |
| `pnpm lint`      | Check lint and formatting (Biome)         |
| `pnpm format`    | Fix lint and formatting                   |
| `pnpm typecheck` | Check types                               |
| `pnpm test`      | Run tests (Vitest)                        |
| `pnpm build`     | Build ESM, CommonJS and type declarations |

## Workflow

1. Fork the repository and create a branch from `develop`: `feat/…`, `fix/…`, `docs/…` or `chore/…`.
2. Write your change and its tests. Tests never call a real provider API: mock it with MSW.
3. If the change affects users, run `pnpm changeset` and commit the generated file.
4. Use [Conventional Commits](https://www.conventionalcommits.org) (`feat: …`, `fix: …`).
5. Open a pull request against `develop`. CI must be green.

`main` only receives released versions.

## Rules every change must respect

- No runtime dependencies.
- Amounts are positive integers: never round silently.
- `collect()` always returns `pending`.
- A webhook is never proof of payment: re-check the status with the provider API.
- The library stores nothing.
- Never put keys, tokens or full phone numbers in logs, error messages, tests or issues.

## Security

Do not report a vulnerability in a public issue. Contact the maintainer privately first,
through their [GitHub profile](https://github.com/carmelle-dev).
