# Xentrikai SAST IA

[![Unit tests](https://github.com/csieteco/xentrikai-sast-action/actions/workflows/unit-tests.yml/badge.svg?branch=master)](https://github.com/csieteco/xentrikai-sast-action/actions/workflows/unit-tests.yml)

GitHub Action que analiza con IA el diff de cada pull request en la plataforma Xentrikai. Comenta el
resultado en el pull request y falla el check cuando hay vulnerabilidades de severidad media o
superior que bloquean el merge.

## Contenido

- [Cómo funciona](#cómo-funciona)
- [Requisitos](#requisitos)
- [Uso](#uso)
- [Ambientes QA y PROD](#ambientes-qa-y-prod)
- [Inputs](#inputs)
- [Comportamiento por evento](#comportamiento-por-evento)
- [Errores frecuentes](#errores-frecuentes)
- [Seguridad](#seguridad)
- [Versiones](#versiones)
- [Migrar desde el workflow con script incluido](#migrar-desde-el-workflow-con-script-incluido)
- [Desarrollo](#desarrollo)

## Cómo funciona

```
Pull request listo ──▶ Action ──POST /ci/runs (diff)──▶ Plataforma Xentrikai
                         │                                  │
                         │◀──GET /ci/runs/{id} (polling)────┤ análisis con IA
                         │                                  │
                         ├──▶ comentario en el PR + resumen del job
                         └──▶ check verde o rojo según el veredicto
```

1. Lee el diff completo del pull request contra la rama destino. Si GitHub no lo entrega por tamaño,
   lo arma archivo por archivo.
2. Envía el diff a la plataforma y consulta el estado hasta tener el veredicto.
3. Publica el reporte en un único comentario del pull request, que se actualiza en cada push, y en
   el resumen del job.
4. Falla el check si hay vulnerabilidades abiertas de severidad media o superior.
5. Al cerrar el pull request avisa a la plataforma. Si se cerró sin merge, la plataforma cierra sus
   vulnerabilidades.

## Requisitos

- Un pipeline configurado en la plataforma sobre el repositorio. Al crearlo o rotar su token, la
  plataforma entrega el token (una sola vez) y el workflow listo para copiar.
- El token guardado en el secreto `XENTRIKAI_PIPELINE_TOKEN`, en
  `Settings > Secrets and variables > Actions` del repositorio.
- Saldo de tokens disponible en la empresa. Sin saldo, el análisis se rechaza y el check falla.

## Uso

Agrega `.github/workflows/xentrikai-sast.yml` en la rama por defecto del repositorio:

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
        uses: csieteco/xentrikai-sast-action@v1.0.1
        with:
          token: ${{ secrets.XENTRIKAI_PIPELINE_TOKEN }}
          api-url: https://<host-del-ambiente>/vulnerability/v1/pipeline
```

Después marca el check `Xentrikai SAST IA` como obligatorio en la protección de la rama destino
(`Settings > Rules` o `Settings > Branches`). Sin ese paso el check informa, pero no bloquea el merge.

| Parte del workflow | Por qué está |
|--------------------|--------------|
| `types` con `ready_for_review` | El análisis corre cuando el PR sale de draft |
| `types` con `closed` | La plataforma se entera del cierre o del merge |
| `pull-requests: write` | Permite publicar el comentario con el reporte |
| `concurrency` | Un push nuevo cancela el análisis anterior del mismo PR |
| `if:` del job | Los PRs en draft no arrancan el job; el check queda `skipped` |

## Ambientes QA y PROD

Hay una sola Action para los dos ambientes. Lo que cambia es a qué API habla y con qué token:

| Qué cambia | QA | PROD |
|------------|----|------|
| `api-url` | URL del API de QA | URL del API de PROD |
| `token` | Token emitido por la plataforma de QA | Token emitido por la plataforma de PROD |

- Cada plataforma genera el workflow con su propia `api-url`. Copia siempre el archivo que entrega
  el ambiente donde creaste el pipeline.
- Los tokens no se cruzan: un token de QA no sirve en PROD, aunque se cambie la URL.
- `api-url` es obligatorio y no tiene default, para que un workflow nunca apunte en silencio a otro
  ambiente.

## Inputs

| Input | Obligatorio | Default | Descripción |
|-------|-------------|---------|-------------|
| `token` | sí | — | Token del pipeline, desde `secrets.XENTRIKAI_PIPELINE_TOKEN` |
| `api-url` | sí | — | URL del API de pipeline del ambiente que emitió el token. Debe ser `https://` |
| `github-token` | no | `github.token` | Token para leer el diff y comentar en el pull request |
| `fail-open` | no | `false` | Con `true`, los errores de la plataforma dejan un warning en vez de fallar |
| `poll-seconds` | no | `10` | Segundos entre cada consulta del estado del análisis |
| `timeout-minutes` | no | `15` | Minutos máximos de espera del análisis |

`fail-open` solo afecta a los errores de la plataforma o de conexión. Un PR con vulnerabilidades
que bloquean el merge siempre falla el check.

## Comportamiento por evento

| Momento del pull request | Qué hace la Action |
|--------------------------|--------------------|
| Abierto, push o reabierto en draft | No analiza ni consume tokens; termina sin fallar |
| Abierto ya listo para revisión | Analiza el diff completo contra la rama destino |
| Marcado "Ready for review" | Analiza el diff completo contra la rama destino |
| Push con el PR listo | Vuelve a analizar el diff completo, con el commit nuevo |
| Cerrado o mergeado | Avisa el cierre a la plataforma, aunque el PR esté en draft |
| PR desde un fork | No se analiza: GitHub no entrega el secreto a los forks |

La Action aplica la regla de draft aunque alguien quite el `if:` del workflow, así que un draft
nunca consume tokens.

## Errores frecuentes

| Mensaje en el check | Causa | Qué hacer |
|---------------------|-------|-----------|
| `Falta el secreto XENTRIKAI_PIPELINE_TOKEN en el repositorio.` | El secreto no existe o el PR viene de un fork | Crear el secreto con el token del pipeline |
| `... no pudo analizar el pull request: INVALID_PIPELINE_TOKEN` | Token desconocido, de otro ambiente o rotado | Copiar el token vigente o rotarlo en la plataforma |
| `... no pudo analizar el pull request: PIPELINE_INACTIVE` | El pipeline está desactivado | Reactivarlo o crear uno nuevo |
| `... no pudo analizar el pull request: INSUFFICIENT_TOKEN_BALANCE` | La empresa no tiene saldo de tokens | Cargar un paquete de tokens |
| `... no pudo analizar el pull request: INVALID_REQUEST (...)` | El diff supera 20 MiB o falta un campo | Revisar los campos que nombra el mensaje |
| `... el análisis superó el tiempo de espera` | El análisis tardó más que `timeout-minutes` | Reintentar o subir `timeout-minutes` |
| `El input api-url debe empezar con https://.` | La URL no usa `https://` | Copiar la URL que entrega la plataforma |
| `Vulnerabilidades que bloquean el merge (media o superior): N.` | El análisis encontró vulnerabilidades abiertas | Corregirlas; el siguiente push vuelve a analizar |
| `... no analizó N de M archivos ...` | El PR tiene más de 3000 archivos | Dividir el PR |

## Seguridad

- El `token` se enmascara en los logs antes de cualquier llamada.
- El token solo viaja a `api-url`, en el header `Authorization`, y la Action rechaza URLs que no sean
  `https://`.
- La Action usa `pull_request`, nunca `pull_request_target`: los PRs de forks no reciben el secreto.
- El workflow pide los permisos mínimos: `contents: read` y `pull-requests: write`.
- Cada versión es un release inmutable: un tag `vX.Y.Z` publicado no se puede mover a otro código.

Para reportar una vulnerabilidad de la Action, ver [SECURITY.md](SECURITY.md).

## Versiones

Cada versión se publica como release inmutable con un tag `vX.Y.Z` (semver). No hay tags móviles
como `v1`: `@v1.0.0` siempre ejecuta el mismo código.

| Tipo | Ejemplo | Cuándo |
|------|---------|--------|
| Patch | `v1.0.1` | Correcciones sin cambios en los inputs |
| Minor | `v1.1.0` | Inputs nuevos opcionales o mejoras compatibles |
| Major | `v2.0.0` | Cambios que rompen el uso actual |

Para recibir las versiones nuevas como pull requests, agrega Dependabot al repositorio:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

## Migrar desde el workflow con script incluido

Los workflows instalados antes de la Action traen el análisis completo dentro de un paso
`actions/github-script`. Siguen funcionando, porque el API no cambió. Para pasar a la Action:

1. Copiar el workflow nuevo que entrega la plataforma al crear el pipeline o rotar su token.
2. Reemplazar `.github/workflows/xentrikai-sast.yml` con ese archivo. El secreto
   `XENTRIKAI_PIPELINE_TOKEN` se mantiene.
3. Verificar en el siguiente PR listo para revisión que el check `Xentrikai SAST IA` corra en verde.

El nombre del check no cambia, así que la protección de rama sigue funcionando sin tocarla.

## Desarrollo

Requiere Node.js 24.

```bash
npm ci
npm test
npm run build
```

| Ruta | Contenido |
|------|-----------|
| `action.yml` | Metadata, inputs y runtime (`node24`) |
| `src/main/index.js` | Punto de entrada: arma `core`, `github` y `fetch` y llama a `run` |
| `src/main/run.js` | Flujo completo: draft, cierre, envío, polling, reporte y veredicto |
| `src/main/diff.js` | Diff del PR, con reconstrucción archivo por archivo |
| `src/main/api.js` | Cliente del API de pipeline |
| `test/` | Tests con `node:test` y dobles de `core`, `github` y `fetch` |
| `dist/index.js` | Bundle de rollup que ejecuta GitHub. Se commitea |

El CI falla si `dist/index.js` no coincide con lo que genera `npm run build` desde `src/`.

`PATCH_OMITTED` en `src/main/diff.js` es un contrato con la plataforma: debe ser igual a
`PATCH_OMITTED_MARKER` del backend.

### Publicar una versión

1. Actualizar `version` en `package.json`, correr `npm run build` y mergear a `master` por PR.
2. Crear el release `vX.Y.Z` desde `master` en GitHub. Con los releases inmutables activos, el tag
   queda fijo al publicarlo.
3. Subir la referencia en el backend de la plataforma: QA la toma desde `develop` y PROD desde el
   release del backend.

## Licencia

[MIT](LICENSE).
