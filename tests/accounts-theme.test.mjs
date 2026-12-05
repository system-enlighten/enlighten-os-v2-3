import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Accounts overview keeps warm Studio theme paper background and surface/rule tokens', () => {
  const accountsCss = fs.readFileSync(new URL('../src/Accounts.css', import.meta.url), 'utf8');
  assert.ok(!accountsCss.includes('.studio-app-content:has(.accounts-dashboard){background:#fff}'));
  assert.ok(accountsCss.includes('.accounts-workspace .studio-app-content:has(.accounts-dashboard){background:var(--studio-paper,#f4f1e8)}'));
  assert.ok(accountsCss.includes('--accounts-grid:var(--studio-rule,#ded8ca)'));
  assert.ok(accountsCss.includes('--accounts-header:var(--studio-surface,#faf8f2)'));
});
