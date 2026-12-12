# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`docs/STATUS.md`** first: current state of the project and next step.
- **`GLOSSARY.md`** at the repo root.
- **`docs/adr/README.md`**: the index of ADRs by zone. Read every ADR listed for the area you're about to work in; the code has no comments and never points to them.

`GLOSSARY.md` and `docs/adr/` exist and are in use: `GLOSSARY.md` at the repo root and numbered ADRs in `docs/adr/`. If the term or decision you need isn't documented yet, **proceed silently**. Don't flag the gap or suggest creating files upfront; the `/domain-modeling` skill extends them when terms or decisions actually get resolved.

## File structure

Single-context repo:

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── README.md                         # index by zone
│   ├── 0001-turno-cerrado-inmutable.md
│   └── …
└── pos-system-client/
    └── src/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0001 (turno cerrado inmutable), but worth reopening because…_
