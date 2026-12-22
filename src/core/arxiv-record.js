import { EDITORIAL_STAGES as STAGE } from './schema.js';

export const ARXIV_DASHBOARD = 'https://arxiv.org/user/';

// A submit/ number belongs to the author's workflow, even if it also looks
// like the archive/YYMMNNN identifier used by arXiv before April 2007.
function submissionNumber(id) {
  return /^(?:submit\/|submission\s*#?\s*)?(\d+)$/i.exec(id)?.[1];
}

function pendingStage(status) {
  switch (String(status || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ')) {
    case 'on hold': return STAGE.ON_HOLD;
    case 'incomplete': return STAGE.DRAFT;
    case 'processing': return STAGE.PROCESSING;
    case 'submitted': return STAGE.QUEUED;
    default: return null;
  }
}

// Only used for records from the signed-in user's dashboard. These are
// navigation links, never additional polling targets.
export function arxivEntry(identifier, status) {
  const id = String(identifier || '').trim().replace(/^arxiv:\s*/i, '');
  const number = submissionNumber(id);
  const pending = pendingStage(status);
  if (number) {
    return {
      token: id, stage: pending || STAGE.SUBMITTED, sourceUrl: ARXIV_DASHBOARD,
      previewUrl: pending && pending !== STAGE.DRAFT ? 'https://arxiv.org/submit/' + number + '/view' : '',
    };
  }
  if (/^submit\//i.test(id)) return null;
  const article = /^(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z.-]*\/\d{2}(?:0[1-9]|1[0-2])\d{3})(v[1-9]\d*)?$/i.exec(id);
  if (!article) return null;
  const token = article[1].toLowerCase();
  if (token.includes('/')) {
    const yymm = Number(token.slice(-7, -3));
    if (yymm > 703 && yymm < 9107) return null;
  }
  // An update may be held even when an older version is public.
  if (pending) return { token, stage: pending, sourceUrl: ARXIV_DASHBOARD };
  return {
    token, version: article[2], stage: STAGE.PREPRINT,
    sourceUrl: 'https://arxiv.org/abs/' + token, pdfUrl: 'https://arxiv.org/pdf/' + token,
  };
}

// Repair the local snapshot and its original events in place. This is not
// a transition on arXiv and must not add a timeline entry or notification.
export function repairArxivSubmission(paper) {
  if (paper.portalId !== 'arxiv' || !submissionNumber(paper.manuscriptId)) return false;
  let changed = false;
  for (const item of [paper, ...(paper.history || []), ...(paper.portalHistory || [])]) {
    if (item.stage !== STAGE.PREPRINT && item.stage !== STAGE.SUBMITTED) continue;
    const stage = pendingStage(item.rawStatus) || STAGE.SUBMITTED;
    if (stage !== item.stage) {
      item.stage = stage;
      changed = true;
    }
  }
  if (/^https:\/\/arxiv\.org\/abs\/submit\/\d+$/i.test(paper.detailUrl)) {
    paper.detailUrl = ARXIV_DASHBOARD;
    changed = true;
  }
  return changed;
}
