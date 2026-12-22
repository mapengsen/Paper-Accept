/**
 * Paper Accept — Encrypted backup codec (PBKDF2-SHA256 + AES-GCM-256)
 * and Markdown / CSV export generators.
 */

const BACKUP_FORMAT = 'accept-paper-encrypted-archive';
const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 250000;

function bytesToBase64(bytes) {
  let str = '';
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < u8.length; i += 1) str += String.fromCharCode(u8[i]);
  return btoa(str);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveArchiveKey(passphrase, saltBytes, cryptoObj = globalThis.crypto) {
  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts full extension snapshot + decrypted vault secrets with a user passphrase.
 */
export async function sealEncryptedArchive(payload, passphrase, cryptoObj = globalThis.crypto) {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  const salt = cryptoObj.getRandomValues(new Uint8Array(16));
  const iv = cryptoObj.getRandomValues(new Uint8Array(12));
  const key = await deriveArchiveKey(passphrase, salt, cryptoObj);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await cryptoObj.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);

  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS },
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    },
    null,
    2
  );
}

/**
 * Decrypts and validates an archive previously created by sealEncryptedArchive.
 */
export async function openEncryptedArchive(archiveJsonText, passphrase, cryptoObj = globalThis.crypto) {
  let parsed;
  try {
    parsed = typeof archiveJsonText === 'string' ? JSON.parse(archiveJsonText) : archiveJsonText;
  } catch {
    throw new Error('Invalid backup file: malformed JSON.');
  }

  if (!parsed || parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION) {
    throw new Error('Unrecognized backup format.');
  }

  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ciphertext = base64ToBytes(parsed.ciphertext);
  const key = await deriveArchiveKey(passphrase, salt, cryptoObj);

  try {
    const plainBuf = await cryptoObj.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  } catch {
    throw new Error('Incorrect passphrase or corrupted backup file.');
  }
}

/**
 * Exports all tracked manuscripts and their status timelines to readable Markdown.
 */
export function renderManuscriptsMarkdown(manuscripts, lang = 'zh-CN') {
  const isZh = lang.startsWith('zh');
  const lines = [];
  lines.push(isZh ? '# Paper Accept · 稿件追踪报告' : '# Paper Accept — Manuscript Tracking Report');
  lines.push('');
  lines.push(`${isZh ? '导出时间' : 'Exported'}: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`);
  lines.push(`${isZh ? '稿件总数' : 'Total manuscripts'}: ${manuscripts.length}`);
  lines.push('');

  const byJournal = new Map();
  for (const m of manuscripts) {
    const key = m.journal || (isZh ? '未分类期刊' : 'Uncategorized');
    if (!byJournal.has(key)) byJournal.set(key, []);
    byJournal.get(key).push(m);
  }

  for (const [journal, items] of byJournal.entries()) {
    lines.push(`## ${journal}`);
    lines.push('');
    for (const m of items) {
      const code = m.manuscriptId ? `\`${m.manuscriptId}\` ` : '';
      lines.push(`### ${code}${m.title}`);
      lines.push('');
      lines.push(`- **${isZh ? '当前阶段' : 'Stage'}**: ${m.stage}`);
      lines.push(`- **${isZh ? '原始状态' : 'Raw Status'}**: ${m.rawStatus}`);
      if (m.submittedDate) lines.push(`- **${isZh ? '投稿日期' : 'Submitted'}**: ${m.submittedDate}`);
      if (m.statusDate) lines.push(`- **${isZh ? '状态更新' : 'Updated'}**: ${m.statusDate}`);
      if (m.reviewCounters) {
        const c = m.reviewCounters;
        lines.push(`- **${isZh ? '审稿进度' : 'Review Progress'}**: invited=${c.invited ?? '-'}, accepted=${c.accepted ?? '-'}, completed=${c.completed ?? '-'}`);
      }
      if (m.detailUrl) lines.push(`- **${isZh ? '链接' : 'Link'}**: ${m.detailUrl}`);
      if (m.notes) lines.push(`- **${isZh ? '备注' : 'Notes'}**: ${m.notes}`);
      const timeline = m.portalHistory?.length ? m.portalHistory : m.history;
      if (Array.isArray(timeline) && timeline.length) {
        lines.push(`- **${isZh ? '状态时间线' : 'Timeline'}**:`);
        for (const ev of timeline) {
          lines.push(`  - \`${ev.date || new Date(ev.at).toISOString().slice(0, 10)}\` — ${ev.rawStatus} (${ev.stage})`);
        }
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

function escapeCsvCell(value) {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function renderManuscriptsCsv(manuscripts) {
  const headers = ['Journal', 'Manuscript ID', 'Title', 'Stage', 'Raw Status', 'Submitted Date', 'Status Date', 'Portal', 'URL', 'Notes'];
  const rows = [headers.map(escapeCsvCell).join(',')];
  for (const m of manuscripts) {
    rows.push(
      [
        m.journal,
        m.manuscriptId,
        m.title,
        m.stage,
        m.rawStatus,
        m.submittedDate || '',
        m.statusDate || '',
        m.portalId || '',
        m.detailUrl || '',
        m.notes || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${rows.join('\n')}`;
}

export function renderRecommendationsMarkdown(record, lang = 'zh-CN') {
  const isZh = lang.startsWith('zh');
  const lines = [];
  lines.push(isZh ? '# Paper Accept · AI 智能选刊推荐报告' : '# Paper Accept — AI Venue Recommendation Report');
  lines.push('');
  lines.push(`**${isZh ? '论文标题' : 'Title'}**: ${record.input?.title || ''}`);
  if (record.input?.field) lines.push(`**${isZh ? '研究领域' : 'Field'}**: ${record.input.field}`);
  lines.push(`**${isZh ? '使用模型' : 'Model'}**: ${record.model || ''}`);
  lines.push('');

  if (record.strategySummary) {
    lines.push(`> ${record.strategySummary}`);
    lines.push('');
  }

  for (const [index, v] of (record.recommendations || []).entries()) {
    lines.push(`## ${index + 1}. ${v.name}${v.shortName ? ` (${v.shortName})` : ''}`);
    lines.push('');
    lines.push(`- **${isZh ? '推荐梯度' : 'Tier'}**: ${v.tierLabel || v.fitTier || '-'}`);
    lines.push(`- **${isZh ? '匹配度' : 'Match Score'}**: ${v.matchScore ?? '-'}/100`);
    if (v.publisher) lines.push(`- **${isZh ? '出版社' : 'Publisher'}**: ${v.publisher}`);
    if (v.issn) lines.push(`- **ISSN**: ${v.issn}`);
    if (v.indexing) lines.push(`- **${isZh ? '分区/检索' : 'Indexing'}**: ${v.indexing}`);
    if (v.reviewCycle) lines.push(`- **${isZh ? '审稿周期' : 'Review Cycle'}**: ${v.reviewCycle}`);
    if (v.openAccess) lines.push(`- **${isZh ? '开放获取' : 'Open Access'}**: ${v.openAccess}`);
    if (v.reason) lines.push(`- **${isZh ? '推荐理由' : 'Why it fits'}**: ${v.reason}`);
    if (v.risks) lines.push(`- **${isZh ? '潜在风险' : 'Risks'}**: ${v.risks}`);
    if (v.advice) lines.push(`- **${isZh ? '投稿建议' : 'Submission Advice'}**: ${v.advice}`);
    if (v.guidelinesUrl) lines.push(`- **${isZh ? '投稿要求网址' : 'Author Guidelines'}**: ${v.guidelinesUrl}`);
    if (v.submissionUrl) lines.push(`- **${isZh ? '投稿入口' : 'Submission Portal'}**: ${v.submissionUrl}`);
    if (v.homepageUrl) lines.push(`- **${isZh ? '期刊官网' : 'Homepage'}**: ${v.homepageUrl}`);
    lines.push('');
  }
  return lines.join('\n');
}
