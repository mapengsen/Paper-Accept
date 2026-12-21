import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CipherBox } from '../src/core/cipher-box.js';
import {
  openEncryptedArchive,
  renderManuscriptsCsv,
  renderManuscriptsMarkdown,
  sealEncryptedArchive,
} from '../src/core/archive-codec.js';
import {
  assertCredentialOriginAllowed,
  detectAccessBarrier,
  ERROR_CODES,
  isCredentialOriginAllowed,
} from '../src/core/safe-fetch.js';

describe('CipherBox, ArchiveCodec, and SafeFetch security', () => {
  it('encrypts and decrypts secrets in CipherBox', async () => {
    const box = new CipherBox();
    await box.putSecret('llm:deepseek', { apiKey: 'sk-test-123456' });
    const recovered = await box.getSecret('llm:deepseek');
    assert.deepEqual(recovered, { apiKey: 'sk-test-123456' });

    const all = await box.dumpAllSecrets();
    assert.equal(all['llm:deepseek'].apiKey, 'sk-test-123456');

    await box.deleteSecret('llm:deepseek');
    assert.equal(await box.getSecret('llm:deepseek'), null);
  });

  it('seals and opens password-encrypted archives and rejects wrong passphrases', async () => {
    const sample = {
      snapshot: { manuscripts: [{ title: 'Paper A' }] },
      secrets: { 'llm:1': { apiKey: 'sk-secret' } },
    };
    const sealed = await sealEncryptedArchive(sample, 'MyStrongPass123');
    assert.equal(sealed.includes('sk-secret'), false);

    const opened = await openEncryptedArchive(sealed, 'MyStrongPass123');
    assert.deepEqual(opened, sample);

    await assert.rejects(
      () => openEncryptedArchive(sealed, 'WrongPass999'),
      /Incorrect passphrase/i
    );
  });

  it('enforces per-portal credential origin allowlist strictly', () => {
    assert.equal(isCredentialOriginAllowed('scholarone', 'https://mc.manuscriptcentral.com/tpami'), true);
    assert.equal(isCredentialOriginAllowed('scholarone', 'https://evil-manuscriptcentral.com/tpami'), false);
    assert.equal(isCredentialOriginAllowed('tcct', 'https://cms.amss.ac.cn/login'), true);
    assert.throws(
      () => assertCredentialOriginAllowed('ieee_rex', 'https://example.com/steal'),
      (err) => err.code === ERROR_CODES.DISALLOWED_ORIGIN
    );
  });

  it('detects Cloudflare / CAPTCHA challenges and login redirects', () => {
    const cf = detectAccessBarrier(403, 'https://mc.manuscriptcentral.com', '<title>Just a moment...</title>');
    assert.equal(cf.kind, ERROR_CODES.HUMAN_CHALLENGE);

    const auth = detectAccessBarrier(200, 'https://susy.mdpi.com/login', '<form><input type="password"></form>');
    assert.equal(auth.kind, ERROR_CODES.AUTH_EXPIRED);
  });

  it('renders Markdown and CSV exports cleanly', () => {
    const items = [
      {
        journal: 'Pattern Recognition',
        manuscriptId: 'PR-26-001',
        title: 'Vision, "Quotes" and More',
        stage: 'review',
        rawStatus: 'Under Review',
        submittedDate: '2026-02-10',
        statusDate: '2026-03-01',
        history: [{ date: '2026-02-10', rawStatus: 'Submitted', stage: 'submitted' }],
      },
    ];
    const md = renderManuscriptsMarkdown(items, 'zh-CN');
    assert.match(md, /Pattern Recognition/);
    assert.match(md, /PR-26-001/);

    const csv = renderManuscriptsCsv(items);
    assert.match(csv, /"Vision, ""Quotes"" and More"/);
  });
});
