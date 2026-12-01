# Contributing to Brand

Thanks for contributing. There is no CLA: you keep copyright to your work and sign off each commit under the Developer Certificate of Origin.

## Scope

This repository owns the O Carro Elétrico group's shared brand guides (`VOZ.md`, `MASCOTES.md`, `NOMES.md`, `DESIGN.md`) and shared web kit (`group.json`, `grupo/*.svg`, `install.js`, `fonts/`, `check.py`, `SHA256SUMS`).

- Use English for `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, code comments and commit messages.
- Use European Portuguese (`pt-PT`, current spelling) for the four guides.
- Keep `install.js` strictly ASCII with English comments.

## Sign-off (DCO)

Every commit must carry a `Signed-off-by` line (`git commit -s`), certifying the [Developer Certificate of Origin](DCO):

```sh
git commit -s -m "brand: tighten host validation in check.py"
```

The name and email must match the commit author. CI (`dco.yml`) rejects PRs with unsigned commits.

## Licences

- Code, data and documentation (`install.js`, `check.py`, `group.json`, guides): [MIT](LICENSE).
- Nunito font: [SIL Open Font License 1.1](fonts/OFL-Nunito.txt).
- Mascots (`grupo/*.svg`): outside the MIT licence (see `README.md`). Never relicense them or add a mascot without its site's agreement.

## Checks

After any change to a shipped file, regenerate `SHA256SUMS` and run the check before opening a PR:

```sh
python3 check.py --write-sums
python3 check.py
```

`checks.yml` runs `python3 check.py` on every PR.

## Review

All changes go through a PR reviewed by CODEOWNERS. Merges into `main` are squash or rebase only; releases are tagged `vX.Y.Z` by the maintainer.
