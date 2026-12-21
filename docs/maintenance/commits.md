# Commits y título del PR

- **Objetivo:** explicar qué revisa el CI en los mensajes de commit y cómo arreglarlo.
- **Fecha:** 2026-12-20 (#654).
- **Estado:** vigente.

## La regla

- Título del PR y primera línea de cada commit: `tipo(ámbito): descripción`
  ([Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/)), sin punto
  final.
- Ninguna línea pasa de 72 caracteres: ni el título del PR, ni el asunto, ni el
  cuerpo de ningún commit. Una tilde o un emoji cuentan como un carácter.

Lo revisa el check «Título del PR y commits (Conventional Commits)»
(`.github/workflows/pr-titulo.yml`). La regla de las líneas está en
`scripts/ci/commit-lines.mjs`.

## Excepciones al largo

- Las líneas `Co-Authored-By:`.
- Un enlace solo en su línea (se permite sangrarlo o ponerlo entre `<>`). Con texto
  o una viñeta en la misma línea, cuenta.
- Los commits de merge y los de Dependabot.

## Si el check falla

El error dice el commit, el número de línea (la 1 es el asunto) y su largo.

1. Último commit: `git commit --amend`.
2. Un commit anterior: `git rebase -i origin/main` y marca `reword`. Sin terminal
   interactiva: `git reset --soft origin/main` y vuelve a commitear por partes.
3. `git push --force-with-lease`.

El check lee como máximo 250 commits por PR, el límite de la API de GitHub.
