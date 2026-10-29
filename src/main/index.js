import * as core from '@actions/core';
import * as github from '@actions/github';
import { run } from './run.js';

try {
  await run({
    core,
    github: github.getOctokit(core.getInput('github-token', { required: true })),
    context: github.context,
    fetch: globalThis.fetch,
  });
} catch (error) {
  core.setFailed(`Xentrikai SAST IA falló: ${error.message}`);
}
