import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameFromFile, parseArgs, resolveNames, slugFromFile } from './seed-partners-lib.mjs';

test('slugFromFile strips extension and kebab-cases', () => {
  assert.equal(slugFromFile('alaji-association.jpg'), 'alaji-association');
  assert.equal(slugFromFile('KFUPM.PNG'), 'kfupm');
  assert.equal(slugFromFile('partner-emblem-01.png'), 'partner-emblem-01');
});

test('nameFromFile title-cases filename stem', () => {
  assert.equal(nameFromFile('devita-care.svg'), 'Devita Care');
  assert.equal(nameFromFile('mazaya-program-copy.jpg'), 'Mazaya Program Copy');
});

test('resolveNames uses provided locales and flags missing Arabic', () => {
  const withNames = resolveNames({ file: 'x.jpg', name_ar: 'عربي', name_en: 'English' });
  assert.deepEqual(withNames, { name_en: 'English', name_ar: 'عربي', needsArabic: false, derived: 'X' });
  const derived = resolveNames({ file: 'devita-care.svg' });
  assert.equal(derived.name_en, 'Devita Care');
  assert.equal(derived.name_ar, 'Devita Care');
  assert.equal(derived.needsArabic, true);
});

test('parseArgs defaults and flags', () => {
  const a = parseArgs(['--dry-run', '--site', 'motmaina_business', '--source-dir', '/tmp/logos']);
  assert.equal(a.dryRun, true);
  assert.equal(a.site, 'motmaina_business');
  assert.equal(a.sourceDir, '/tmp/logos');
});
