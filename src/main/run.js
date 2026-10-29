import { pipelineClient } from './api.js';
import { pullRequestDiff } from './diff.js';

export const MARKER = '<!-- 7wayops-sast -->';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function run({ core, github, context, fetch, sleep = wait, now = Date.now }) {
  const token = core.getInput('token');
  if (token) {
    core.setSecret(token);
  }
  const failOpen = core.getInput('fail-open') === 'true';
  const giveUp = (message) => (failOpen ? core.warning(message) : core.setFailed(message));
  const pr = context.payload.pull_request;
  if (!pr) {
    core.setFailed('Esta Action solo corre en eventos pull_request.');
    return;
  }
  if (!token) {
    giveUp('Falta el secreto XENTRIKAI_PIPELINE_TOKEN en el repositorio.');
    return;
  }
  const apiUrl = core.getInput('api-url').replace(/\/+$/, '');
  if (!apiUrl.startsWith('https://')) {
    core.setFailed('El input api-url debe empezar con https://.');
    return;
  }
  const call = pipelineClient({ apiUrl, token, fetch });

  if (context.payload.action === 'closed') {
    try {
      const closure = await call(`/ci/pull-requests/${pr.number}/close`, {
        method: 'POST',
        body: JSON.stringify({ merged: pr.merged === true }),
      });
      core.info(`Vulnerabilidades cerradas: ${closure.closed_vulnerabilities.length}.`);
    } catch (error) {
      core.warning(`No se pudo informar el cierre del pull request: ${error.message}`);
    }
    return;
  }
  if (pr.draft) {
    core.info('El pull request está en draft: se analiza cuando esté listo para revisión.');
    return;
  }

  const pollMs = Number(core.getInput('poll-seconds')) * 1000;
  const deadline = now() + Number(core.getInput('timeout-minutes')) * 60000;
  let run;
  let unreviewed = 0;
  try {
    const pullDiff = await pullRequestDiff({ core, github, context, pr });
    unreviewed = pullDiff.unreviewed;
    run = await call('/ci/runs', {
      method: 'POST',
      body: JSON.stringify({
        pull_request: {
          number: pr.number,
          title: pr.title,
          url: pr.html_url,
          source_branch: pr.head.ref,
          target_branch: pr.base.ref,
          head_sha: pr.head.sha,
        },
        diff: pullDiff.diff,
      }),
    });
    core.info(`Ejecución ${run.id} en cola.`);
    while (run.status === 'QUEUED' || run.status === 'RUNNING') {
      if (now() > deadline) {
        throw new Error('el análisis superó el tiempo de espera');
      }
      await sleep(pollMs);
      run = await call(`/ci/runs/${run.id}`);
    }
  } catch (error) {
    giveUp(`Xentrikai SAST IA no pudo analizar el pull request: ${error.message}`);
    return;
  }

  const unreviewedNotice =
    `Xentrikai SAST IA no analizó ${unreviewed} de ${pr.changed_files} archivos: ` +
    'GitHub entrega hasta 3000 por pull request.';
  const report =
    unreviewed > 0 ? `${run.report_markdown}\n\n> ⚠️ ${unreviewedNotice}` : run.report_markdown;
  await publishReport({ github, context, pr, report });
  await core.summary.addRaw(report).write();

  if (unreviewed > 0) {
    giveUp(unreviewedNotice);
  }
  if (run.status === 'FAILED') {
    core.setFailed(`Vulnerabilidades que bloquean el merge (media o superior): ${run.blocking_count}.`);
  } else if (run.status === 'ERROR') {
    giveUp(`Xentrikai SAST IA no pudo completar el análisis: ${run.error}`);
  } else if (unreviewed === 0) {
    core.info('Sin vulnerabilidades que bloqueen el merge.');
  }
}

async function publishReport({ github, context, pr, report }) {
  const issue = { owner: context.repo.owner, repo: context.repo.repo };
  const comments = await github.paginate(github.rest.issues.listComments, {
    ...issue,
    issue_number: pr.number,
    per_page: 100,
  });
  const previous = comments.find((comment) => (comment.body || '').includes(MARKER));
  if (previous) {
    await github.rest.issues.updateComment({ ...issue, comment_id: previous.id, body: report });
  } else {
    await github.rest.issues.createComment({ ...issue, issue_number: pr.number, body: report });
  }
}
