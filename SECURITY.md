# Política de seguridad

## Reportar una vulnerabilidad

No abras un issue público. Usa **Security > Report a vulnerability** de este repositorio para
reportarla en privado.

## Cómo protege la Action tus secretos

- El `token` se enmascara en los logs antes de cualquier llamada.
- Solo se envía a `api-url`, en el header `Authorization`, y la Action rechaza URLs que no sean
  `https://`.
- La Action no usa `pull_request_target`: los pull requests de forks no reciben el secreto.
- Cada versión es un release inmutable. Un tag `vX.Y.Z` publicado no se puede mover a otro código.
