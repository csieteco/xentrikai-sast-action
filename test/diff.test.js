import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PATCH_OMITTED, fileDiff } from '../src/main/diff.js';

describe('fileDiff', () => {
  it('given a modified file when rebuilt then it writes both sides and the patch', () => {
    const file = { filename: 'src/login.py', status: 'modified', changes: 2, patch: '@@ -1 +1 @@\n-a\n+b' };

    assert.equal(
      fileDiff(file),
      'diff --git a/src/login.py b/src/login.py\n--- a/src/login.py\n+++ b/src/login.py\n@@ -1 +1 @@\n-a\n+b\n',
    );
  });

  it('given added and removed files when rebuilt then the missing side is /dev/null', () => {
    const added = fileDiff({ filename: 'a.py', status: 'added', changes: 1, patch: '@@ -0,0 +1 @@\n+x' });
    const removed = fileDiff({ filename: 'b.py', status: 'removed', changes: 1, patch: '@@ -1 +0,0 @@\n-x' });

    assert.match(added, /^diff --git a\/a.py b\/a.py\n--- \/dev\/null\n\+\+\+ b\/a.py\n/);
    assert.match(removed, /^diff --git a\/b.py b\/b.py\n--- a\/b.py\n\+\+\+ \/dev\/null\n/);
  });

  it('given a renamed file without changes when rebuilt then it keeps the previous name and no patch', () => {
    const file = { filename: 'src/auth.py', previous_filename: 'src/auth_old.py', status: 'renamed', changes: 0 };

    assert.equal(fileDiff(file), 'diff --git a/src/auth_old.py b/src/auth.py\n--- a/src/auth_old.py\n+++ b/src/auth.py\n');
  });

  it('given a file whose patch GitHub omitted when rebuilt then it carries the platform marker', () => {
    const file = { filename: 'db/seed.sql', status: 'modified', changes: 90000 };

    assert.equal(PATCH_OMITTED, 'Patch omitted by the provider: too large');
    assert.ok(fileDiff(file).endsWith(`+++ b/db/seed.sql\n${PATCH_OMITTED}\n`));
  });
});
