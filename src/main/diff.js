// Contrato con la plataforma: debe coincidir con PATCH_OMITTED_MARKER del backend.
export const PATCH_OMITTED = 'Patch omitted by the provider: too large';

export function fileDiff(file) {
  const before = file.previous_filename || file.filename;
  const lines = [`diff --git a/${before} b/${file.filename}`];
  lines.push(file.status === 'added' ? '--- /dev/null' : `--- a/${before}`);
  lines.push(file.status === 'removed' ? '+++ /dev/null' : `+++ b/${file.filename}`);
  if (file.patch) {
    lines.push(file.patch);
  } else if (file.changes > 0) {
    lines.push(PATCH_OMITTED);
  }
  return `${lines.join('\n')}\n`;
}

export async function pullRequestDiff({ core, github, context, pr }) {
  const pull = { owner: context.repo.owner, repo: context.repo.repo, pull_number: pr.number };
  try {
    const { data } = await github.rest.pulls.get({ ...pull, mediaType: { format: 'diff' } });
    return { diff: data, unreviewed: 0 };
  } catch (error) {
    if (error.status !== 406) {
      throw error;
    }
    core.info('GitHub no entrega el diff completo: se arma archivo por archivo.');
    const files = await github.paginate(github.rest.pulls.listFiles, { ...pull, per_page: 100 });
    return {
      diff: files.map(fileDiff).join(''),
      unreviewed: Math.max(pr.changed_files - files.length, 0),
    };
  }
}
