/**
 * Paper Accept — Editorial status classifier and date normalizer.
 * Maps heterogeneous publisher status labels into a single canonical stage.
 */

import { EDITORIAL_STAGES, TERMINAL_STAGES } from './schema.js';

const STAGE_RULES = [
  // Withdrawn / removed first so "withdrawn by author" never gets misclassified
  {
    stage: EDITORIAL_STAGES.WITHDRAWN,
    patterns: [
      /\bwithdrawn\b/i,
      /\bremoved by author\b/i,
      /\barchived without review\b/i,
      /撤稿|已撤回|作者撤回/,
    ],
  },
  // Accepted / production / published
  {
    stage: EDITORIAL_STAGES.ACCEPTED,
    patterns: [
      /(?<!reviewer\s)(?<!invitations?\s)\baccept(?:ed|ance)?\b(?!\s*:\s*\d+)(?!.*(?:with|after|pending|conditional|subject to).*(?:revision|changes|modifications))/i,
      /\bfinal accept/i,
      /\bin production\b/i,
      /\bproduction\s+(?:stage|started|in progress)\b/i,
      /\bproofs?\s+(?:available|sent|corrected|ready)\b/i,
      /\bpublished\b/i,
      /\bavailable online\b/i,
      /\bcompleted\s*-\s*accept\b/i,
      /\bfinal files?\s+approved\b/i,
      /\bcopyediting\b/i,
      /\btypesetting\b/i,
      /已接收|录用|正式录用|见刊|已发表|校样|排版中/,
    ],
  },
  // Revision required / conditional acceptance / reject & resubmit
  {
    stage: EDITORIAL_STAGES.REVISION,
    patterns: [
      /\breject(?:ed)?\s*(?:and|&|\/)\s*resubmit\b/i,
      /\bencourage(?:d)?\s+(?:to\s+)?resubmi/i,
      /\bresubmit\s+for\s+review\b/i,
      /\bmajor\s+revision/i,
      /\bminor\s+revision/i,
      /\bmoderate\s+revision/i,
      /\brevision\s+(?:requested|required|needed|due|incomplete|sent back|invited)\b/i,
      /\bawaiting\s+revision\b/i,
      /\bawaiting\s+author\s+(?:revision|response|resubmission|changes)\b/i,
      /\bconditional(?:ly)?\s+accept/i,
      /\baccept(?:ed)?\s+(?:with|subject to|pending|after)\s+(?:minor|major|mandatory)?\s*(?:revision|changes|modifications)/i,
      /\breturned\s+to\s+author\b/i,
      /\bsent\s+back\s+to\s+author\b/i,
      /\bunsubmitted\s+revision\b/i,
      /\bneed(?:s)?\s+revision\b/i,
      /\brevise\b/i,
      /大修|小修|修改|退修|返修|需修改|拒稿重投|有条件录用/,
    ],
  },
  // Rejected / desk reject / declined (after checking reject-and-resubmit!)
  {
    stage: EDITORIAL_STAGES.REJECTED,
    patterns: [
      /\breject(?:ed|ion)?\b/i,
      /\bdeclined?\b/i,
      /\bnot\s+selected\b/i,
      /\bdesk\s+reject/i,
      /\bcompleted\s*-\s*reject\b/i,
      /\btransferred\s+to\s+another\s+journal\b/i,
      /\btransfer\s+offered\b/i,
      /拒稿|已拒|退稿|不予录用/,
    ],
  },
  // Decision pending / awaiting final decision / RRC
  {
    stage: EDITORIAL_STAGES.DECISION,
    patterns: [
      /\bdecision\s+in\s+process\b/i,
      /\brequired\s+reviews?\s+completed?\b/i,
      /\bawaiting\s+(?:eic|ei?c|editor(?:-in-chief)?|ae|associate\s+editor|final|ed|managing\s+editor)?\s*decision\b/i,
      /\bawaiting\s+(?:ae|associate\s+editor|se|senior\s+editor|handling\s+editor)\s+recommendation\b/i,
      /\bpending\s+(?:editor\s+)?decision\b/i,
      /\bready\s+for\s+decision\b/i,
      /\breview(?:s|ers?)?\s+completed?\b/i,
      /\bevaluating\s+recommendation\b/i,
      /\bmaking\s+decision\b/i,
      /待决定|等待决定|审稿完成|终审|主编决定|等待编辑决定/,
    ],
  },
  // Under peer review
  {
    stage: EDITORIAL_STAGES.REVIEW,
    patterns: [
      /\bunder\s+review\b/i,
      /\bin\s+peer\s+review\b/i,
      /\bpeer\s+review\b/i,
      /\bawaiting\s+reviewer\s+(?:scores?|reports?|assignment|selection|invitation)\b/i,
      /\bawaiting\s+referee\s+(?:reports?|selection)\b/i,
      /\breviewer(?:s)?\s+(?:invited|assigned|accepted|selected)\b/i,
      /\bout\s+for\s+review\b/i,
      /\bwith\s+referees?\b/i,
      /\bsent\s+to\s+reviewers?\b/i,
      /\bexternal\s+review\b/i,
      /外审|审稿中|评审中|专家审稿|邀请审稿/,
    ],
  },
  // The MTS wording alone doesn't identify a peer-review milestone.
  {
    stage: EDITORIAL_STAGES.CONSIDERATION,
    patterns: [/\bunder\s+consideration\b/i],
  },
  // Editorial screening / with editor / technical check
  {
    stage: EDITORIAL_STAGES.EDITORIAL,
    patterns: [
      /\bwith\s+(?:the\s+)?editor\b/i,
      /\beditor\s+(?:assigned|invited|appointed|handling)\b/i,
      /\bawaiting\s+(?:admin|editorial\s+office|eic|ae|editor|associate\s+editor|se)\s*(?:processing|checklist|assignment|selection|screening|assessment)?\b/i,
      /\btechnical\s+check\b/i,
      /\bquality\s+check\b/i,
      /\binitial\s+(?:assessment|check|screening|validation)\b/i,
      /\beditorial\s+(?:assessment|screening|check|office)\b/i,
      /\bunder\s+editorial\s+(?:consideration|review|assessment)\b/i,
      /\bin\s+screening\b/i,
      /\bpre-?check\b/i,
      /编辑处理|初审|形式审查|技术审查|分配编辑|编辑评估/,
    ],
  },
  // Initial submission / draft / submitted
  {
    stage: EDITORIAL_STAGES.SUBMITTED,
    patterns: [
      /\bsubmitted\s+to\s+journal\b/i,
      /\bmanuscript\s+submitted\b/i,
      /\bnew\s+submission\b/i,
      /\bsubmission\s+received\b/i,
      /\brevision\s+submitted\b/i,
      /\bresubmitted\b/i,
      /\breceived\b/i,
      /\bsubmitted\b/i,
      /\bincomplete\s+submission\b/i,
      /\bdraft\b/i,
      /已投稿|已提交|新投稿|修回已提交|收稿/,
    ],
  },
];

function matchStageText(text) {
  const clean = String(text || '').trim();
  if (!clean) return EDITORIAL_STAGES.UNKNOWN;
  for (const rule of STAGE_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(clean)) {
        return rule.stage;
      }
    }
  }
  return EDITORIAL_STAGES.UNKNOWN;
}

/**
 * Classifies a raw status string into one of EDITORIAL_STAGES.
 * Always evaluates the primary rawStatus first so reviewer counter subtitles
 * (e.g. "Invited: 4, Accepted: 2") never override the editorial stage.
 */
export function classifyEditorialStage(rawStatus, extraHint = '') {
  const primary = matchStageText(rawStatus);
  if (primary !== EDITORIAL_STAGES.UNKNOWN) return primary;
  return matchStageText(extraHint);
}

/**
 * Determines whether a raw status explicitly represents a Reject & Resubmit
 * outcome (so a subsequent submission with the same title links back to it).
 */
export function isRejectAndResubmit(rawStatus) {
  const text = String(rawStatus || '');
  return /\breject(?:ed)?\s*(?:and|&|\/)\s*resubmit\b/i.test(text)
    || /\bencourage(?:d)?\s+(?:to\s+)?resubmi/i.test(text)
    || /拒稿重投/.test(text);
}

export function isTerminalStage(stage) {
  return TERMINAL_STAGES.has(stage);
}

const MONTH_MAP = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

/**
 * Parses common academic portal date strings into ISO YYYY-MM-DD format.
 * Supports:
 *  - ISO strings / timestamps (ms or sec)
 *  - DD-Mon-YYYY (ScholarOne: "14-Mar-2026")
 *  - Mon DD, YYYY ("Mar 14, 2026", "March 14, 2026")
 *  - DD Mon YYYY ("14 March 2026")
 *  - YYYY/MM/DD, YYYY-MM-DD, YYYY年M月D日
 *  - MM/DD/YYYY or DD/MM/YYYY (disambiguated when >12)
 */
export function normalizeDateIso(input) {
  if (input === null || input === undefined || input === '') return null;

  if (typeof input === 'number' && Number.isFinite(input)) {
    const ms = input < 1e12 ? input * 1000 : input;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }

  const text = String(input).trim();
  if (!text) return null;

  // Numeric epoch string
  if (/^\d{10,13}$/.test(text)) {
    return normalizeDateIso(Number(text));
  }

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD (optionally with time)
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // Chinese date YYYY年M月D日
  m = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/);
  if (m) {
    return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // DD-Mon-YYYY, DD Mon YYYY and Nature MTS ordinals such as "3rd Dec 26".
  m = text.match(/^(\d{1,2})(?:\s*(?:st|nd|rd|th))?[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4}|\d{2})\b/i);
  if (m) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon !== undefined) {
      let year = Number(m[3]);
      if (m[3].length === 2) year += year >= 90 ? 1900 : 2000;
      const day = Number(m[1]);
      if (day > new Date(Date.UTC(year, mon + 1, 0)).getUTCDate()) return null;
      return toIsoDate(year, mon + 1, day);
    }
  }

  // Mon DD, YYYY or Month DD YYYY
  m = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m) {
    const mon = MONTH_MAP[m[1].toLowerCase()];
    if (mon !== undefined) {
      return toIsoDate(Number(m[3]), mon + 1, Number(m[2]));
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    if (a > 12 && b <= 12) return toIsoDate(y, b, a);
    return toIsoDate(y, a, b);
  }

  // Fallback native Date.parse
  const parsed = Date.parse(text);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return null;
}

function toIsoDate(year, month, day) {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Computes elapsed whole days since a given ISO date or timestamp.
 */
export function daysElapsedSince(dateOrMs, nowMs = Date.now()) {
  if (!dateOrMs) return null;
  let ts = typeof dateOrMs === 'number' ? dateOrMs : Date.parse(dateOrMs);
  if (Number.isNaN(ts)) return null;
  const diff = Math.floor((nowMs - ts) / 86400000);
  return diff >= 0 ? diff : 0;
}

/**
 * Extracts structured review progress counters if present in status text
 * (e.g., Elsevier Track "2 of 4 reviews completed", "Invited: 5, Accepted: 3").
 */
export function parseReviewCounters(rawText) {
  const text = String(rawText || '');
  const invitedMatch = text.match(/invited[:\s]+(\d+)/i);
  const acceptedMatch = text.match(/(?:accepted|agreed)[:\s]+(\d+)/i);
  const completedMatch = text.match(/completed[:\s]+(\d+)/i);
  const ratioMatch = text.match(/(\d+)\s*(?:of|\/)\s*(\d+)\s*reviews?\s*completed/i);

  const counters = {};
  if (invitedMatch) counters.invited = Number(invitedMatch[1]);
  if (acceptedMatch) counters.accepted = Number(acceptedMatch[1]);
  if (completedMatch) counters.completed = Number(completedMatch[1]);
  if (ratioMatch) {
    counters.completed = Number(ratioMatch[1]);
    if (counters.accepted === undefined) counters.accepted = Number(ratioMatch[2]);
  }
  return Object.keys(counters).length ? counters : null;
}
