const details = (errors, prefix = '') =>
  Object.entries(errors || {}).flatMap(([field, value]) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? details(value, `${prefix}${field}.`)
      : [`${prefix}${field}: ${[].concat(value).join(' ')}`],
  );

export function pipelineClient({ apiUrl, token, fetch }) {
  return async (path, init = {}) => {
    const response = await fetch(`${apiUrl}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const fields = details(body.errors);
      const message = body.message || `HTTP ${response.status}`;
      throw new Error(fields.length ? `${message} (${fields.join('; ')})` : message);
    }
    return body.record;
  };
}
