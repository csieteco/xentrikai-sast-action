export const PULL_REQUEST = {
  number: 42,
  title: 'Login con usuario y clave',
  html_url: 'https://github.com/csieteco/banca-movil-api/pull/42',
  head: { ref: 'feature/login', sha: 'a3f8d2e9c1b7' },
  base: { ref: 'develop' },
  changed_files: 1,
};

export const DIFF =
  'diff --git a/src/login.py b/src/login.py\n--- a/src/login.py\n+++ b/src/login.py\n' +
  '@@ -1 +1 @@\n-a\n+b\n';

export const API_URL = 'https://api.7wayops.co/vulnerability/v1/pipeline';

const DEFAULT_INPUTS = {
  token: 'swo_test',
  'api-url': API_URL,
  'fail-open': 'false',
  'poll-seconds': '0',
  'timeout-minutes': '15',
};

export function scenario({
  inputs = {},
  action = 'synchronize',
  pullRequest = PULL_REQUEST,
  diff = DIFF,
  diffStatus = null,
  files = [],
  comments = [],
  responses = [],
} = {}) {
  const result = { failed: [], warnings: [], infos: [], secrets: [], summary: [], requests: [], calls: [] };
  const pending = [...responses];
  const values = { ...DEFAULT_INPUTS, ...inputs };

  const core = {
    getInput: (name) => values[name] ?? '',
    setSecret: (secret) => result.secrets.push(secret),
    info: (message) => result.infos.push(message),
    warning: (message) => result.warnings.push(message),
    setFailed: (message) => result.failed.push(message),
    summary: {
      addRaw(text) {
        result.summary.push(text);
        return this;
      },
      write: async () => {},
    },
  };
  const github = {
    rest: {
      pulls: {
        get: async (params) => {
          result.calls.push({ method: 'pulls.get', params });
          if (diffStatus) {
            throw Object.assign(new Error('diff'), { status: diffStatus });
          }
          return { data: diff };
        },
        listFiles: 'pulls.listFiles',
      },
      issues: {
        listComments: 'issues.listComments',
        createComment: async (params) => result.calls.push({ method: 'issues.createComment', params }),
        updateComment: async (params) => result.calls.push({ method: 'issues.updateComment', params }),
      },
    },
    paginate: async (method, params) => {
      result.calls.push({ method, params });
      return method === 'pulls.listFiles' ? files : comments;
    },
  };
  const context = {
    repo: { owner: 'csieteco', repo: 'banca-movil-api' },
    payload: { action, pull_request: pullRequest },
  };
  const fetch = async (url, init = {}) => {
    result.requests.push({
      url,
      method: init.method || 'GET',
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : null,
    });
    const { status, body } = pending.shift();
    return { ok: status < 400, status, json: async () => body };
  };

  return { core, github, context, fetch, result, sleep: async () => {} };
}

export const queued = { status: 202, body: { ok: true, record: { id: 'run-1', status: 'QUEUED' } } };

export const finished = (record) => ({ status: 200, body: { ok: true, record: { id: 'run-1', ...record } } });
