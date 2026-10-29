# Xentrikai SAST IA

GitHub Action que analiza con IA el diff de cada pull request en la plataforma Xentrikai. Comenta el
resultado en el pull request y falla el check cuando hay vulnerabilidades de severidad media o
superior que bloquean el merge.

## Requisitos

- Un pipeline configurado en la plataforma sobre el repositorio. Al crearlo o rotarlo, la plataforma
  entrega el token y el workflow listo para copiar.
- El token guardado en el secreto `XENTRIKAI_PIPELINE_TOKEN`, en
  `Settings > Secrets and variables > Actions` del repositorio.

## Uso

Agrega `.github/workflows/xentrikai-sast.yml` en la rama por defecto:

```yaml
name: Xentrikai SAST IA

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review, closed]

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: xentrikai-sast-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  sast:
    name: Xentrikai SAST IA
    if: github.event.action == 'closed' || github.event.pull_request.draft == false
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - name: Análisis SAST con IA
        uses: csieteco/xentrikai-sast-action@v1.0.0
        with:
          token: ${{ secrets.XENTRIKAI_PIPELINE_TOKEN }}
          api-url: https://<host-del-ambiente>/vulnerability/v1/pipeline
```

Para que el check bloquee el merge, márcalo como obligatorio en la protección de la rama destino.

## Inputs

| Input | Obligatorio | Default | Descripción |
|-------|-------------|---------|-------------|
| `token` | sí | — | Token del pipeline, desde `secrets.XENTRIKAI_PIPELINE_TOKEN` |
| `api-url` | sí | — | URL del API de pipeline del ambiente que emitió el token. Debe ser `https://` |
| `github-token` | no | `github.token` | Token para leer el diff y comentar en el pull request |
| `fail-open` | no | `false` | Con `true`, los errores de la plataforma dejan un warning en vez de fallar |
| `poll-seconds` | no | `10` | Segundos entre cada consulta del estado del análisis |
| `timeout-minutes` | no | `15` | Minutos máximos de espera del análisis |

## Qué hace

1. Lee el diff completo del pull request contra la rama destino. Si GitHub no lo entrega por tamaño,
   lo arma archivo por archivo.
2. Envía el diff a la plataforma y espera el veredicto.
3. Publica el reporte en un único comentario del pull request, que se actualiza en cada push, y en
   el resumen del job.
4. Falla el check si hay vulnerabilidades que bloquean el merge.
5. Al cerrar el pull request avisa a la plataforma. Si se cerró sin merge, la plataforma cierra sus
   vulnerabilidades.

Los pull requests en draft no se analizan: el análisis corre al marcarlos "Ready for review" y en
cada push posterior, siempre sobre el diff completo contra la rama destino. El `if:` del job evita
que el job arranque, y la Action aplica la misma regla por si alguien lo quita del workflow. Los
pull requests que vienen de forks tampoco se analizan, porque GitHub no les entrega el secreto.

## Versiones

Cada versión se publica como un release inmutable con un tag `vX.Y.Z` (semver). Una vez publicado,
el tag no se mueve ni se borra: `@v1.0.0` siempre ejecuta el mismo código.

- **Patch** (`v1.0.1`): correcciones sin cambios en los inputs.
- **Minor** (`v1.1.0`): inputs nuevos opcionales o mejoras compatibles.
- **Major** (`v2.0.0`): cambios que rompen el uso actual.

Para recibir las versiones nuevas como pull requests, agrega Dependabot al repositorio:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

## Desarrollo

```bash
npm ci
npm test
npm run build
```

`dist/index.js` se commitea junto con `src/`. El CI falla si no coinciden.

### Publicar una versión

1. Actualizar `version` en `package.json`, correr `npm run build` y mergear a `master`.
2. Crear el release `vX.Y.Z` desde `master` en GitHub.
3. Subir la referencia en el backend de la plataforma: QA la toma desde `develop` y PROD desde el
   release.
