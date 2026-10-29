import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARKER, run } from '../src/main/run.js';
import { API_URL, DIFF, PULL_REQUEST, finished, queued, scenario } from './fakes.js';

const PULL = { owner: 'csieteco', repo: 'banca-movil-api', pull_number: 42 };

describe('run', () => {
  it('given a clean pull request when analyzed then it submits the diff, polls, comments and passes', async () => {
    const deps = scenario({
      responses: [queued, finished({ status: 'RUNNING' }), finished({ status: 'PASSED', report_markdown: 'Sin hallazgos.' })],
    });

    await run(deps);

    const { result } = deps;
    assert.deepEqual(
      result.requests.map(({ url, method }) => [method, url]),
      [
        ['POST', `${API_URL}/ci/runs`],
        ['GET', `${API_URL}/ci/runs/run-1`],
        ['GET', `${API_URL}/ci/runs/run-1`],
      ],
    );
    assert.deepEqual(result.requests[0].body, {
      pull_request: {
        number: 42,
        title: 'Login con usuario y clave',
        url: 'https://github.com/csieteco/banca-movil-api/pull/42',
        source_branch: 'feature/login',
        target_branch: 'develop',
        head_sha: 'a3f8d2e9c1b7',
      },
      diff: DIFF,
    });
    assert.equal(result.requests[0].headers.Authorization, 'Bearer swo_test');
    assert.deepEqual(result.calls[0], { method: 'pulls.get', params: { ...PULL, mediaType: { format: 'diff' } } });
    assert.deepEqual(result.calls.at(-1), {
      method: 'issues.createComment',
      params: { owner: 'csieteco', repo: 'banca-movil-api', issue_number: 42, body: 'Sin hallazgos.' },
    });
    assert.deepEqual(result.summary, ['Sin hallazgos.']);
    assert.deepEqual(result.failed, []);
    assert.ok(result.infos.includes('Sin vulnerabilidades que bloqueen el merge.'));
  });

  it('given the token when the action starts then it is masked before any request', async () => {
    const deps = scenario({ responses: [finished({ status: 'PASSED', report_markdown: 'ok' })] });

    await run(deps);

    assert.deepEqual(deps.result.secrets, ['swo_test']);
  });

  it('given a previous report comment when analyzed again then it updates that comment', async () => {
    const deps = scenario({
      comments: [{ id: 7, body: 'otro' }, { id: 9, body: `${MARKER}\nreporte viejo` }],
      responses: [finished({ status: 'PASSED', report_markdown: `${MARKER}\nnuevo` })],
    });

    await run(deps);

    assert.deepEqual(deps.result.calls.at(-1), {
      method: 'issues.updateComment',
      params: { owner: 'csieteco', repo: 'banca-movil-api', comment_id: 9, body: `${MARKER}\nnuevo` },
    });
  });

  it('given blocking vulnerabilities when analyzed then the check fails with the count', async () => {
    const deps = scenario({ responses: [finished({ status: 'FAILED', blocking_count: 2, report_markdown: 'r' })] });

    await run(deps);

    assert.deepEqual(deps.result.failed, ['Vulnerabilidades que bloquean el merge (media o superior): 2.']);
  });

  it('given the platform could not finish when analyzed then the check fails with its error', async () => {
    const deps = scenario({ responses: [finished({ status: 'ERROR', error: 'sin saldo', report_markdown: 'r' })] });

    await run(deps);

    assert.deepEqual(deps.result.failed, ['Xentrikai SAST IA no pudo completar el análisis: sin saldo']);
  });

  for (const [body, error] of [
    [
      {
        ok: false,
        message: 'INVALID_REQUEST',
        errors: {
          diff: ['El diff supera el máximo de 20 MiB.'],
          pull_request: { number: ['Not a valid integer.'], head_sha: 'Formato inválido.' },
        },
      },
      'INVALID_REQUEST (diff: El diff supera el máximo de 20 MiB.; pull_request.number: Not a valid integer.; ' +
        'pull_request.head_sha: Formato inválido.)',
    ],
    [{ ok: false, message: 'PIPELINE_INACTIVE' }, 'PIPELINE_INACTIVE'],
    [{}, 'HTTP 400'],
  ]) {
    it(`given a rejected run when analyzed then the check names the failing fields (${error})`, async () => {
      const deps = scenario({ responses: [{ status: 400, body }] });

      await run(deps);

      assert.deepEqual(deps.result.failed, [`Xentrikai SAST IA no pudo analizar el pull request: ${error}`]);
      assert.deepEqual(deps.result.requests.map(({ method }) => method), ['POST']);
    });
  }

  it('given fail-open when the platform rejects the run then it only warns', async () => {
    const deps = scenario({
      inputs: { 'fail-open': 'true' },
      responses: [{ status: 402, body: { ok: false, message: 'INSUFFICIENT_TOKEN_BALANCE' } }],
    });

    await run(deps);

    assert.deepEqual(deps.result.failed, []);
    assert.deepEqual(deps.result.warnings, [
      'Xentrikai SAST IA no pudo analizar el pull request: INSUFFICIENT_TOKEN_BALANCE',
    ]);
  });

  it('given an analysis that never ends when polling then it fails on the timeout', async () => {
    let clock = 0;
    const deps = scenario({
      inputs: { 'timeout-minutes': '1' },
      responses: [queued, finished({ status: 'RUNNING' })],
    });
    deps.now = () => clock;
    deps.sleep = async () => {
      clock += 61_000;
    };

    await run(deps);

    assert.deepEqual(deps.result.failed, [
      'Xentrikai SAST IA no pudo analizar el pull request: el análisis superó el tiempo de espera',
    ]);
  });

  it('given github refuses the full diff when analyzed then it rebuilds it per file', async () => {
    const files = [
      { filename: 'src/login.py', status: 'modified', changes: 2, patch: '@@ -1 +1 @@\n-a\n+b' },
      { filename: 'src/auth.py', previous_filename: 'src/auth_old.py', status: 'renamed', changes: 0 },
    ];
    const deps = scenario({ diffStatus: 406, files, responses: [finished({ status: 'PASSED', report_markdown: 'ok' })] });

    await run(deps);

    const { result } = deps;
    assert.deepEqual(result.calls.slice(0, 2), [
      { method: 'pulls.get', params: { ...PULL, mediaType: { format: 'diff' } } },
      { method: 'pulls.listFiles', params: { ...PULL, per_page: 100 } },
    ]);
    assert.ok(result.infos.includes('GitHub no entrega el diff completo: se arma archivo por archivo.'));
    assert.equal(
      result.requests[0].body.diff,
      `${DIFF}diff --git a/src/auth_old.py b/src/auth.py\n--- a/src/auth_old.py\n+++ b/src/auth.py\n`,
    );
    assert.deepEqual(result.failed, []);
  });

  it('given github lists fewer files than the pull request when analyzed then the check fails', async () => {
    const files = [{ filename: 'src/login.py', status: 'modified', changes: 2, patch: '@@ -1 +1 @@\n-a\n+b' }];
    const notice = 'Xentrikai SAST IA no analizó 3001 de 3002 archivos: GitHub entrega hasta 3000 por pull request.';
    const deps = scenario({
      pullRequest: { ...PULL_REQUEST, changed_files: 3002 },
      diffStatus: 406,
      files,
      responses: [finished({ status: 'PASSED', report_markdown: 'Sin hallazgos.' })],
    });

    await run(deps);

    const { result } = deps;
    assert.deepEqual(result.failed, [notice]);
    assert.ok(!result.infos.includes('Sin vulnerabilidades que bloqueen el merge.'));
    const comment = result.calls.find(({ method }) => method === 'issues.createComment');
    assert.equal(comment.params.body, `Sin hallazgos.\n\n> ⚠️ ${notice}`);
  });

  it('given github fails for another reason when reading the diff then the check fails', async () => {
    const deps = scenario({ diffStatus: 500 });

    await run(deps);

    assert.deepEqual(deps.result.failed, ['Xentrikai SAST IA no pudo analizar el pull request: diff']);
    assert.deepEqual(deps.result.calls.map(({ method }) => method), ['pulls.get']);
    assert.deepEqual(deps.result.requests, []);
  });

  for (const merged of [true, false]) {
    it(`given a closed pull request (merged=${merged}) when the action runs then it reports the closure only`, async () => {
      const deps = scenario({
        action: 'closed',
        pullRequest: { ...PULL_REQUEST, merged },
        responses: [{ status: 200, body: { ok: true, record: { closed_vulnerabilities: ['v-1', 'v-2'] } } }],
      });

      await run(deps);

      const { result } = deps;
      assert.deepEqual(result.requests.map(({ method, url, body }) => [method, url, body]), [
        ['POST', `${API_URL}/ci/pull-requests/42/close`, { merged }],
      ]);
      assert.deepEqual(result.calls, []);
      assert.deepEqual(result.infos, ['Vulnerabilidades cerradas: 2.']);
    });
  }

  for (const action of ['opened', 'synchronize', 'reopened']) {
    it(`given a draft pull request (${action}) when the action runs then it skips the analysis`, async () => {
      const deps = scenario({ action, pullRequest: { ...PULL_REQUEST, draft: true } });

      await run(deps);

      const { result } = deps;
      assert.deepEqual(result.requests, []);
      assert.deepEqual(result.calls, []);
      assert.deepEqual(result.failed, []);
      assert.deepEqual(result.infos, ['El pull request está en draft: se analiza cuando esté listo para revisión.']);
    });
  }

  it('given a pull request marked ready for review when the action runs then it analyzes it', async () => {
    const deps = scenario({
      action: 'ready_for_review',
      pullRequest: { ...PULL_REQUEST, draft: false },
      responses: [finished({ status: 'PASSED', report_markdown: 'ok' })],
    });

    await run(deps);

    assert.deepEqual(deps.result.requests.map(({ url }) => url), [`${API_URL}/ci/runs`]);
  });

  it('given a draft pull request that closes when the action runs then it still reports the closure', async () => {
    const deps = scenario({
      action: 'closed',
      pullRequest: { ...PULL_REQUEST, draft: true, merged: false },
      responses: [{ status: 200, body: { ok: true, record: { closed_vulnerabilities: [] } } }],
    });

    await run(deps);

    assert.deepEqual(deps.result.requests.map(({ url, body }) => [url, body]), [
      [`${API_URL}/ci/pull-requests/42/close`, { merged: false }],
    ]);
  });

  it('given the closure cannot be reported when the pull request closes then it only warns', async () => {
    const deps = scenario({ action: 'closed', responses: [{ status: 500, body: {} }] });

    await run(deps);

    assert.deepEqual(deps.result.failed, []);
    assert.deepEqual(deps.result.warnings, ['No se pudo informar el cierre del pull request: HTTP 500']);
  });

  it('given a missing secret when the action runs then it fails without calling the platform', async () => {
    const deps = scenario({ inputs: { token: '' } });

    await run(deps);

    assert.deepEqual(deps.result.failed, ['Falta el secreto XENTRIKAI_PIPELINE_TOKEN en el repositorio.']);
    assert.deepEqual(deps.result.secrets, []);
    assert.deepEqual(deps.result.requests, []);
  });

  it('given an api-url without https when the action runs then it refuses to send the token', async () => {
    const deps = scenario({ inputs: { 'api-url': 'http://api.7wayops.co/vulnerability/v1/pipeline' } });

    await run(deps);

    assert.deepEqual(deps.result.failed, ['El input api-url debe empezar con https://.']);
    assert.deepEqual(deps.result.requests, []);
  });

  it('given an api-url with a trailing slash when the action runs then it calls the same paths', async () => {
    const deps = scenario({
      inputs: { 'api-url': `${API_URL}/` },
      responses: [finished({ status: 'PASSED', report_markdown: 'ok' })],
    });

    await run(deps);

    assert.equal(deps.result.requests[0].url, `${API_URL}/ci/runs`);
  });

  it('given an event that is not a pull request when the action runs then it fails', async () => {
    const deps = scenario({ pullRequest: null });

    await run(deps);

    assert.deepEqual(deps.result.failed, ['Esta Action solo corre en eventos pull_request.']);
  });
});
