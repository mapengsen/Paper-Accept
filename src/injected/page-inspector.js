/**
 * Accept paper — Page inspector content script.
 * Runs read-only inspection of the live tab DOM to detect submitted manuscripts
 * across classic table-based systems (ScholarOne, Editorial Manager, MDPI,
 * PaperCept, OJS) and modern SPA portals (Springer Nature Research Hub / SNAPP,
 * Wiley Author Services, IEEE Author Portal, Elsevier Track).
 */

(() => {
  if (globalThis.__apPageInspectorLoaded) return;
  globalThis.__apPageInspectorLoaded = true;

  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  const HEADER_HINTS = {
    id: /(?:manuscript|paper|submission|article|tracking|ref)\s*(?:id|no\.?|number|#)|\bid\b|稿件号|编号/i,
    title: /(?:manuscript\s*)?title|article\s*title|paper\s*title|标题|题目/i,
    status: /(?:current\s*)?status|decision|stage|state|审稿状态|状态/i,
    journal: /journal|publication|venue|期刊|会议/i,
    date: /submitted|submission\s*date|created|received|updated|date|日期|时间/i,
  };

  const STATUS_TEXT_RE = /\b(submission\s+received|submitted(?:\s+to\s+journal)?|technical\s+check|quality\s+check|initial\s+(?:assessment|check)|editor\s+(?:assigned|invited|appointed)|with\s+(?:the\s+)?editor|editorial\s+assessment|under\s+(?:peer\s+)?review|peer\s+review|reviewers?\s+(?:invited|assigned|accepted)|reviews?\s+completed|decision\s+(?:in\s+process|pending)|awaiting\s+(?:reviewer|referee|ae|eic|editor|admin|decision|revision)|(?:major|minor)\s+revision|revision\s+(?:requested|required|needed|submitted)|reject(?:ed)?\s*(?:and|&)\s*resubmit|accepted?|in\s+production|published|rejected?|declined?|withdrawn)\b|审稿中|外审|编辑处理|需修改|大修|小修|待决定|已接收|已录用|已拒稿|已投稿/i;

  const DATE_TEXT_RE = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{1,2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4})\b/i;

  const NOISE_TEXT_RE = /how\s+was\s+your\s+experience|give\s+(?:us\s+)?feedback|cartoon\s+face|very\s+unhappy|very\s+happy|cookie\s+(?:settings|policy)|privacy\s+statement|accept\s+all\s+cookies|skip\s+to\s+(?:main\s+)?content/i;

  const ACTION_LABEL_RE = /^(?:view|track|continue|details|submission\s+details|view\s+details|view\s+submission|track\s+your\s+submission|track\s+progress|open|submit|submit\s+revision|withdraw|manage|actions?|more\s+details?|read\s+more|show\s+more|hide\s+details?)$/i;

  const STEPPER_SUFFIX_RE = /\s*[-–—:]\s*(?:in\s+progress|completed|complete|done|current|pending|upcoming|not\s+started)\s*$/i;

  const NOISE_SELECTOR = [
    'header',
    'footer',
    'nav',
    'aside',
    '[role="dialog"]',
    '[role="banner"]',
    '[role="navigation"]',
    '[role="contentinfo"]',
    '[class*="feedback" i]',
    '[id*="feedback" i]',
    '[class*="survey" i]',
    '[id*="survey" i]',
    '[class*="cookie" i]',
    '[id*="cookie" i]',
    '[aria-label*="feedback" i]',
    '[data-testid*="feedback" i]',
  ].join(',');

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function cleanTitle(rawTitle) {
    return cleanText(rawTitle)
      .replace(/\s*[-–|·:]\s*(?:ScholarOne Manuscripts|Editorial Manager|Author Center|Author Portal|Track your submission|Research Exchange|Springer Nature|Your submissions|Nature).*$/i, '')
      .trim();
  }

  function isInsideNoise(el) {
    if (!el || typeof el.closest !== 'function') return false;
    if (el.closest(NOISE_SELECTOR)) return true;
    const text = cleanText(el.textContent || '').slice(0, 300);
    return NOISE_TEXT_RE.test(text);
  }

  function isInvalidTitleCandidate(text) {
    const s = cleanText(text);
    if (!s || s.length < 4) return true;
    if (/^[-–—•·]/.test(s)) return true;
    if (ACTION_LABEL_RE.test(s)) return true;
    if (NOISE_TEXT_RE.test(s)) return true;
    if (/^(?:in\s+progress|completed|pending|current\s+status|status|journal|submission\s+id|manuscript\s+id|submitted(?:\s+on)?|last\s+updated|your\s+submissions?|active\s+submissions?|all\s+submissions?|drafts?|progress|timeline|stage)$/i.test(s)) {
      return true;
    }
    if (STEPPER_SUFFIX_RE.test(s) && STATUS_TEXT_RE.test(s)) return true;
    if (UUID_RE.test(s) && s.length <= 42) return true;
    if (DATE_TEXT_RE.test(s) && s.length <= 28) return true;
    return false;
  }

  /**
   * Returns visible text lines of an element while excluding visually-hidden
   * screen-reader descriptions (like cartoon face alt labels) and noise subtrees.
   */
  function getVisibleLines(root) {
    if (!root) return [];
    const lines = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let currentLine = '';

    const flush = () => {
      const cleaned = cleanText(currentLine);
      if (cleaned && !NOISE_TEXT_RE.test(cleaned)) {
        lines.push(cleaned);
      }
      currentLine = '';
    };

    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest('script, style, noscript, svg, template')) continue;
      if (parent.closest(NOISE_SELECTOR)) continue;
      if (parent.closest('.sr-only, .u-visually-hidden, .visually-hidden, [class*="visually-hidden" i], [class*="sr-only" i]')) {
        continue;
      }
      const style = window.getComputedStyle ? window.getComputedStyle(parent) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;

      const txt = node.nodeValue || '';
      if (!txt.trim()) continue;

      const isBlockBoundary = parent.matches('div, p, li, dt, dd, h1, h2, h3, h4, h5, h6, tr, td, th, section, article, span, a, time');
      if (isBlockBoundary && currentLine) {
        flush();
      }
      currentLine += ` ${txt}`;
    }
    flush();

    // Deduplicate adjacent identical lines
    return lines.filter((line, idx) => idx === 0 || line !== lines[idx - 1]);
  }

  /**
   * Extracts labeled key/value metadata from <dl>, label/value siblings, or "Key: Value" lines.
   */
  function extractCardKeyValues(card, lines) {
    const kv = {};
    if (!card) return kv;

    // 1) <dt> / <dd>
    const dts = Array.from(card.querySelectorAll('dt'));
    for (const dt of dts) {
      if (isInsideNoise(dt)) continue;
      const dd = dt.nextElementSibling;
      if (dd && dd.tagName === 'DD') {
        const k = cleanText(dt.textContent).replace(/:$/, '').toLowerCase();
        const v = cleanText(dd.textContent);
        if (k && v && !NOISE_TEXT_RE.test(v)) kv[k] = v;
      }
    }

    // 2) "Label: Value" or adjacent label + value lines
    const knownLabels = /^(journal|publication|submitted\s+to|submission\s+id|manuscript\s+id|manuscript\s+number|title|manuscript\s+title|article\s+title|current\s+status|status|stage|submitted(?:\s+on)?|submission\s+date|date\s+submitted|last\s+updated|updated(?:\s+on)?)$/i;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const colon = line.match(/^([A-Za-z ]{3,28}):\s*(.+)$/);
      if (colon) {
        const k = colon[1].trim().toLowerCase();
        const v = colon[2].trim();
        if (v && !NOISE_TEXT_RE.test(v) && !(k in kv)) kv[k] = v;
        continue;
      }
      const bare = line.replace(/:$/, '').trim();
      if (knownLabels.test(bare) && i + 1 < lines.length) {
        const nextVal = lines[i + 1];
        const k = bare.toLowerCase();
        if (nextVal && !knownLabels.test(nextVal.replace(/:$/, '').trim()) && !(k in kv)) {
          kv[k] = nextVal;
        }
      }
    }
    return kv;
  }

  /**
   * Extracts the active status from a progress stepper (<ol>/<ul>) or status badges.
   */
  function extractActiveStatusFromCard(card, lines, kv) {
    // 1) Explicit active progress step (e.g. "With editor - in progress" or aria-current="step")
    const stepItems = Array.from(
      card.querySelectorAll('ol li, ul li, [class*="step" i], [class*="progress" i] li, [aria-current]')
    );

    let activeStepText = '';
    for (const item of stepItems) {
      if (isInsideNoise(item)) continue;
      const fullText = cleanText(item.textContent || '');
      if (!fullText || fullText.length > 160) continue;

      const isCurrent = item.getAttribute('aria-current') === 'step'
        || item.getAttribute('aria-current') === 'true'
        || /in\s+progress|current\s+stage|current\s+step/i.test(fullText)
        || /(?:active|current|in-progress)/i.test(item.className || '');

      if (isCurrent) {
        const cleaned = cleanText(fullText.replace(STEPPER_SUFFIX_RE, '').replace(/\bcurrent\s+(?:stage|step)\b/gi, ''));
        if (cleaned && STATUS_TEXT_RE.test(cleaned)) {
          activeStepText = cleaned;
          break;
        }
        // Sometimes label and "- in progress" are split across child spans
        const matched = fullText.match(STATUS_TEXT_RE);
        if (matched) {
          activeStepText = cleanText(matched[0]);
          break;
        }
      }
    }
    if (activeStepText) return activeStepText;

    // 2) Explicit labeled status from <dl> or "Status: ..."
    const labeledStatus = kv['current status'] || kv.status || kv.stage;
    if (labeledStatus && !isInvalidTitleCandidate(labeledStatus)) {
      return cleanText(labeledStatus.replace(STEPPER_SUFFIX_RE, ''));
    }

    // 3) Dedicated status badge element
    const badgeEl = card.querySelector(
      '[data-testid*="status" i], [data-testid*="stage" i], [class*="status" i]:not(ol):not(ul), [class*="badge" i], [class*="pill" i]'
    );
    if (badgeEl && !isInsideNoise(badgeEl)) {
      const badgeTxt = cleanText(badgeEl.textContent).replace(STEPPER_SUFFIX_RE, '').trim();
      if (badgeTxt && badgeTxt.length <= 90 && STATUS_TEXT_RE.test(badgeTxt)) {
        return badgeTxt;
      }
    }

    // 4) Scan visible lines for a line tagged "in progress" first, then latest status phrase
    const inProgressLine = lines.find((l) => /in\s+progress/i.test(l) && STATUS_TEXT_RE.test(l));
    if (inProgressLine) {
      return cleanText(inProgressLine.replace(STEPPER_SUFFIX_RE, ''));
    }

    const statusLines = lines.filter((l) => l.length <= 100 && STATUS_TEXT_RE.test(l) && !/completed/i.test(l));
    if (statusLines.length) {
      return cleanText(statusLines[statusLines.length - 1].replace(STEPPER_SUFFIX_RE, ''));
    }

    const anyMatch = lines.join(' ').match(STATUS_TEXT_RE);
    return anyMatch ? cleanText(anyMatch[0]) : 'Submitted';
  }

  /**
   * Dedicated surgical extractor for Springer Nature Author Dashboard
   * (`researcher.nature.com/your-submissions`) and SNAPP detail pages
   * (`submission.springernature.com/submission-details/<uuid>`).
   */
  function inspectSpringerNaturePage() {
    const host = location.hostname.toLowerCase();
    if (!host.includes('springernature.com') && !host.includes('nature.com')) return null;

    const mainRoot = document.querySelector('main') || document.body;
    if (!mainRoot) return [];

    // Case A: Single submission detail page (/submission-details/<uuid>)
    const pageUuid = location.href.match(UUID_RE)?.[0] || '';
    if (pageUuid && /submission-details|submit-revision|submissions\//i.test(location.pathname)) {
      const lines = getVisibleLines(mainRoot);
      const kv = extractCardKeyValues(mainRoot, lines);
      const h1 = cleanText(mainRoot.querySelector('h1')?.textContent || '');
      const h2 = cleanText(mainRoot.querySelector('h2')?.textContent || '');
      const title = kv['manuscript title'] || kv['article title'] || kv.title
        || (!isInvalidTitleCandidate(h1) ? h1 : '')
        || (!isInvalidTitleCandidate(h2) ? h2 : '')
        || `Springer Nature Submission (${pageUuid.slice(0, 8)})`;
      const journal = kv.journal || kv['submitted to'] || kv.publication || 'Springer Nature';
      const rawStatus = extractActiveStatusFromCard(mainRoot, lines, kv);
      const submittedDate = kv['submitted on'] || kv['date submitted'] || kv.submitted || lines.join(' ').match(DATE_TEXT_RE)?.[0] || '';

      return [
        {
          portalId: 'springer_snapp',
          publisher: 'Springer Nature',
          manuscriptId: kv['submission id'] || kv['manuscript id'] || pageUuid,
          title,
          journal,
          rawStatus,
          submittedDate,
          detailUrl: location.href,
          portalUrl: 'https://researcher.nature.com/your-submissions',
        },
      ];
    }

    // Case B: Submissions list page (researcher.nature.com/your-submissions or submission.springernature.com)
    // Find all unique submission UUIDs referenced by links inside <main>
    const subLinks = Array.from(mainRoot.querySelectorAll('a[href]')).filter((a) => {
      if (isInsideNoise(a)) return false;
      const href = a.href || '';
      return /submission-details|submit-revision|\/submissions?\/[0-9a-f-]{8,}|track\.springernature\.com|mts-[a-z0-9-]+\.nature\.com/i.test(href)
        || UUID_RE.test(href);
    });

    const groupsByKey = new Map();
    for (const a of subLinks) {
      const uuid = (a.href.match(UUID_RE) || [])[0]?.toLowerCase() || a.href;
      if (!groupsByKey.has(uuid)) groupsByKey.set(uuid, []);
      groupsByKey.get(uuid).push(a);
    }

    const allUniqueKeys = new Set(groupsByKey.keys());
    const countUniqueSubmissionsInside = (el) => {
      const innerLinks = el.querySelectorAll('a[href]');
      const foundKeys = new Set();
      for (const a of innerLinks) {
        const key = (a.href.match(UUID_RE) || [])[0]?.toLowerCase() || a.href;
        if (allUniqueKeys.has(key)) foundKeys.add(key);
      }
      return foundKeys.size;
    };

    const records = [];
    for (const [key, anchors] of groupsByKey.entries()) {
      // Walk up from the first anchor to find the TIGHTEST container owning ONLY this submission
      let card = anchors[0].parentElement;
      let bestCard = card;
      while (card && card !== mainRoot && card !== document.body) {
        if (card.querySelector(NOISE_SELECTOR) || NOISE_TEXT_RE.test(card.textContent || '')) {
          break;
        }
        const subCount = countUniqueSubmissionsInside(card);
        if (subCount > 1) break;
        if (subCount === 1) {
          bestCard = card;
        }
        // Stop at semantic card boundary if it already holds heading + status/date
        const hasHeading = Boolean(card.querySelector('h1, h2, h3, h4, dt'));
        const hasStatus = STATUS_TEXT_RE.test(card.textContent || '');
        if (card.matches('article, li, [class*="card" i], [data-testid*="submission" i]') && hasHeading && hasStatus) {
          bestCard = card;
          break;
        }
        card = card.parentElement;
      }

      if (!bestCard) continue;
      const lines = getVisibleLines(bestCard);
      const kv = extractCardKeyValues(bestCard, lines);

      // 1) Title: prefer explicit heading or non-action anchor text inside this tight card
      let title = kv['manuscript title'] || kv['article title'] || kv.title || '';
      if (!title) {
        const headings = Array.from(bestCard.querySelectorAll('h1, h2, h3, h4, [data-testid*="title" i], [class*="title" i]'))
          .filter((el) => !isInsideNoise(el) && !el.closest('ol, ul'));
        for (const h of headings) {
          const txt = cleanText(h.textContent);
          if (!isInvalidTitleCandidate(txt)) {
            title = txt;
            break;
          }
        }
      }
      if (!title) {
        for (const a of anchors) {
          const txt = cleanText(a.textContent);
          if (!isInvalidTitleCandidate(txt) && txt.length >= 8) {
            title = txt;
            break;
          }
        }
      }
      if (!title) {
        title = lines.find((l) => !isInvalidTitleCandidate(l) && !STATUS_TEXT_RE.test(l) && l.length >= 12) || '';
      }

      // 2) Journal: explicit <dt>/label, journal selector, journal homepage link, or clean metadata line
      let journal = kv.journal || kv['submitted to'] || kv.publication || '';
      if (!journal) {
        const jEl = bestCard.querySelector('[data-testid*="journal" i], [class*="journal" i], [class*="publication" i]');
        const jTxt = cleanText(jEl?.textContent || '');
        if (jTxt && !isInvalidTitleCandidate(jTxt) && jTxt !== title) {
          journal = jTxt;
        }
      }
      if (!journal) {
        const jLink = Array.from(bestCard.querySelectorAll('a[href]')).find((a) => (
          /nature\.com\/[a-z0-9-]+|link\.springer\.com\/journal|biomedcentral\.com/i.test(a.href)
          && !/submission-details|your-submissions/i.test(a.href)
        ));
        if (jLink) journal = cleanText(jLink.textContent);
      }
      if (!journal) {
        // Look for a concise clean metadata line that isn't the title, status, date, UUID, or stepper text
        journal = lines.find((l) => (
          l !== title
          && l.length >= 3
          && l.length <= 90
          && !isInvalidTitleCandidate(l)
          && !STATUS_TEXT_RE.test(l)
          && !DATE_TEXT_RE.test(l)
          && !UUID_RE.test(l)
          && !/^(?:corresponding|co-?author|author|role|type|article|research|original|revision|stage|step)/i.test(l)
        )) || 'Springer Nature';
      }

      // 3) Current active status from stepper / badge / labels
      const rawStatus = extractActiveStatusFromCard(bestCard, lines, kv);

      // 4) Submission ID & dates
      const uuidShort = UUID_RE.test(key) ? key : '';
      const manuscriptId = kv['submission id'] || kv['manuscript id'] || kv['manuscript number'] || uuidShort;
      const submittedDate = kv['submitted on'] || kv['date submitted'] || kv['submission date'] || kv.submitted
        || lines.join(' ').match(DATE_TEXT_RE)?.[0] || '';
      const statusDate = kv['last updated'] || kv['updated on'] || '';

      if (!title && !manuscriptId) continue;

      records.push({
        portalId: 'springer_snapp',
        publisher: 'Springer Nature',
        manuscriptId,
        title: title || `Springer Nature Submission (${manuscriptId.slice(0, 8)})`,
        journal,
        rawStatus,
        submittedDate,
        statusDate,
        detailUrl: anchors[0].href || location.href,
        portalUrl: 'https://researcher.nature.com/your-submissions',
      });
    }

    return records;
  }

  function detectLoginWall() {
    const host = location.hostname.toLowerCase();
    const bodyText = (document.body?.innerText || '').slice(0, 6000);

    if (
      /^(?:idp|idp-personal-authenticator|identity|auth|login)\./i.test(host)
      || /\/(?:login|signin|sign-in|auth\/login|oauth|authorize)\b/i.test(location.pathname)
      || /scienceconnect\.io/i.test(host)
    ) {
      return true;
    }

    const passInput = document.querySelector('input[type="password"]');
    if (passInput && passInput.offsetParent !== null) {
      return true;
    }

    if (
      /\b(?:log\s*in|sign\s*in)\s+to\s+(?:view|access|continue|your\s+account|track)/i.test(bodyText)
      && !STATUS_TEXT_RE.test(bodyText)
    ) {
      return true;
    }

    return false;
  }

  function detectHumanChallenge() {
    const bodyText = (document.body?.innerText || '').slice(0, 4000);
    return Boolean(
      document.querySelector('iframe[src*="recaptcha"], iframe[src*="turnstile"], iframe[src*="hcaptcha"], #cf-turnstile')
    ) || /just a moment\.\.\.|verify you are human|checking your browser/i.test(bodyText);
  }

  function detectExplicitEmpty() {
    const bodyText = (document.body?.innerText || '').slice(0, 6000);
    return /\b(?:you have no|no\s+(?:active\s+)?submissions?(?:\s+yet)?|no\s+manuscripts?\s+found|0\s+submissions?)\b|暂无投稿|没有投稿记录/i.test(bodyText);
  }

  function inspectElsevierSpa() {
    if (!location.hostname.includes('track.authorhub.elsevier.com')) return null;
    const uuid = (location.href.match(UUID_RE) || [])[0] || '';
    if (!uuid) return null;

    const text = document.body?.innerText || '';
    const titleEl = document.querySelector('h1, h2, [data-testid*="title" i]');
    const title = cleanText(titleEl?.textContent || '')
      || cleanText(text.match(/(?:Article title|Title)[:\s]+([^\n]{5,240})/i)?.[1] || '');
    const journal = cleanText(text.match(/(?:Submitted to|Journal)[:\s]+([^\n]{3,140})/i)?.[1] || 'Elsevier Journal');
    const status = cleanText(text.match(/(?:Current status|Status)[:\s]+([^\n]{3,120})/i)?.[1] || '');
    const invited = text.match(/Review invitations sent[:\s]+(\d+)/i)?.[1];
    const accepted = text.match(/Review invitations accepted[:\s]+(\d+)/i)?.[1];
    const completed = text.match(/Reviews completed[:\s]+(\d+)/i)?.[1];

    const counters = (invited || accepted || completed)
      ? {
          invited: Number(invited || 0),
          accepted: Number(accepted || 0),
          completed: Number(completed || 0),
        }
      : null;

    if (!title && !status && !counters) return null;

    return {
      portalId: 'elsevier',
      elsevierUuid: uuid,
      manuscripts: [
        {
          portalId: 'elsevier',
          publisher: 'Elsevier',
          manuscriptId: uuid.slice(0, 8).toUpperCase(),
          title: title || `Elsevier Submission (${uuid.slice(0, 8)})`,
          journal,
          rawStatus: status || (counters ? 'Under Review' : 'With Editor'),
          reviewCounters: counters,
          detailUrl: location.href,
          portalUrl: location.href,
        },
      ],
    };
  }

  function inspectTablesInDom() {
    const journalFallback = cleanTitle(document.title) || location.hostname;
    const detected = [];
    const tables = Array.from(document.querySelectorAll('table'));

    for (const table of tables) {
      if (isInsideNoise(table) || table.querySelector('table')) continue;
      const rows = Array.from(table.querySelectorAll('tr'));
      if (rows.length < 2) continue;

      const headerRow = rows.find((r) => r.querySelectorAll('th').length >= 2) || rows[0];
      const headers = Array.from(headerRow.querySelectorAll('th, td')).map((c) => cleanText(c.textContent));

      const cols = { id: -1, title: -1, status: -1, journal: -1, date: -1 };
      headers.forEach((h, i) => {
        if (cols.id < 0 && HEADER_HINTS.id.test(h)) cols.id = i;
        else if (cols.title < 0 && HEADER_HINTS.title.test(h)) cols.title = i;
        else if (cols.status < 0 && HEADER_HINTS.status.test(h)) cols.status = i;
        else if (cols.journal < 0 && HEADER_HINTS.journal.test(h)) cols.journal = i;
        else if (cols.date < 0 && HEADER_HINTS.date.test(h)) cols.date = i;
      });

      const score = (cols.status >= 0 ? 3 : 0) + (cols.title >= 0 ? 3 : 0) + (cols.id >= 0 ? 2 : 0) + (cols.date >= 0 ? 1 : 0);
      if (score < 4) continue;

      const headerIndex = rows.indexOf(headerRow);
      for (const row of rows.slice(headerIndex + 1)) {
        const cells = Array.from(row.querySelectorAll('td, th'));
        if (!cells.length) continue;
        const rowText = cleanText(row.textContent);
        if (!rowText || /^no\s+(?:manuscripts|submissions|records)|暂无/i.test(rowText)) continue;

        const titleCell = cols.title >= 0 ? cells[cols.title] : null;
        const idCell = cols.id >= 0 ? cells[cols.id] : null;
        const statusCell = cols.status >= 0 ? cells[cols.status] : null;
        const journalCell = cols.journal >= 0 ? cells[cols.journal] : null;
        const dateCell = cols.date >= 0 ? cells[cols.date] : null;

        const title = cleanText(titleCell?.textContent || '').replace(/\s*(?:View Submission|Action Links)$/i, '');
        const manuscriptId = cleanText(idCell?.textContent || '');
        if (!title && !manuscriptId) continue;

        const statusLines = String(statusCell?.innerText || statusCell?.textContent || '')
          .split('\n')
          .map((s) => s.trim())
          .filter((s) => s && !/^(?:ADM|AE|EIC|SE):/i.test(s));

        const link = titleCell?.querySelector('a[href]') || idCell?.querySelector('a[href]');

        detected.push({
          portalId: inferPortalId(location.hostname),
          manuscriptId,
          title: title || `Manuscript ${manuscriptId}`,
          journal: cleanText(journalCell?.textContent || '') || journalFallback,
          rawStatus: statusLines[0] || cleanText(statusCell?.textContent || '') || 'Submitted',
          subStatus: statusLines.slice(1).join(' · '),
          submittedDate: cleanText(dateCell?.textContent || ''),
          detailUrl: link?.href || location.href,
          portalUrl: location.href,
        });
      }
    }

    return detected;
  }

  function inspectEmbeddedJsonState() {
    const portalId = inferPortalId(location.hostname);
    const results = [];
    const scripts = Array.from(document.querySelectorAll('script[type="application/json"], script#__NEXT_DATA__'));

    function walk(node, depth = 0) {
      if (!node || depth > 8) return;
      if (Array.isArray(node)) {
        for (const item of node) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const title = item.title || item.manuscriptTitle || item.articleTitle || item.paperTitle;
            const status = item.currentStage?.name || item.status?.label || item.statusDescription || item.statusName || item.workflowStatus || item.status;
            const journal = item.journalTitle || item.journalName || item.journal?.title || item.journal?.name || item.publicationTitle;
            if (typeof title === 'string' && !isInvalidTitleCandidate(title) && typeof status === 'string' && STATUS_TEXT_RE.test(status)) {
              results.push({
                portalId,
                manuscriptId: String(item.manuscriptId || item.submissionId || item.displayId || item.id || ''),
                title: cleanText(title),
                journal: cleanText(journal || cleanTitle(document.title) || location.hostname),
                rawStatus: cleanText(status),
                submittedDate: String(item.submittedAt || item.submittedDate || item.submissionDate || item.createdAt || ''),
                statusDate: String(item.updatedAt || item.statusDate || item.lastModifiedDate || ''),
                detailUrl: item.url || location.href,
                portalUrl: location.href,
              });
            }
          }
          walk(item, depth + 1);
        }
        return;
      }
      if (typeof node === 'object') {
        for (const val of Object.values(node)) {
          walk(val, depth + 1);
        }
      }
    }

    for (const s of scripts) {
      try {
        walk(JSON.parse(s.textContent || ''));
      } catch {
        // Ignore non-JSON script tags
      }
    }
    return results;
  }

  /**
   * Hardened SPA card extractor for non-Springer portals (Wiley, IEEE Author Portal, OJS v3).
   * Strictly ignores feedback widgets, nav/footer, and progress stepper <li> items.
   */
  function inspectSpaSubmissionCards() {
    const portalId = inferPortalId(location.hostname);
    const publisherMap = {
      wiley: 'Wiley',
      ieee_rex: 'IEEE',
      mdpi: 'MDPI',
    };
    const publisher = publisherMap[portalId] || '';
    const found = [];
    const seen = new Set();

    const cardNodes = document.querySelectorAll(
      'article, [data-testid*="submission" i], [data-testid*="manuscript" i], [class*="submission-card" i], [class*="manuscript-card" i], [class*="submission-item" i]'
    );

    for (const card of cardNodes) {
      if (isInsideNoise(card)) continue;
      if (card.querySelectorAll('article, [class*="submission-card" i]').length > 1) continue;

      const lines = getVisibleLines(card);
      const joined = lines.join(' ');
      if (joined.length < 24 || joined.length > 2600) continue;

      const statusMatch = joined.match(STATUS_TEXT_RE);
      if (!statusMatch) continue;

      const kv = extractCardKeyValues(card, lines);
      const headingEl = card.querySelector('h1, h2, h3, h4, [data-testid*="title" i], [class*="title" i]');
      let title = kv['manuscript title'] || kv.title || cleanText(headingEl?.textContent || '');
      if (isInvalidTitleCandidate(title)) {
        title = lines.find((l) => !isInvalidTitleCandidate(l) && !STATUS_TEXT_RE.test(l) && l.length >= 12) || '';
      }
      if (isInvalidTitleCandidate(title)) continue;

      const rawStatus = extractActiveStatusFromCard(card, lines, kv);
      const journal = kv.journal || kv['submitted to'] || publisher || cleanTitle(document.title) || location.hostname;
      const link = card.querySelector('a[href*="/submission"], a[href*="/manuscript"], a[href]');
      const hrefUuid = link?.href?.match(UUID_RE)?.[0] || '';
      const idMatch = joined.match(/(?:Submission\s*ID|Manuscript\s*(?:ID|Number|#))[:\s#]*([A-Z0-9-]{5,40})/i)
        || joined.match(/\b([A-Z]{2,10}[-_]\d{2,4}[-_][A-Z0-9-]{2,14})\b/);
      const manuscriptId = kv['submission id'] || kv['manuscript id'] || idMatch?.[1] || hrefUuid;
      const dateMatch = joined.match(DATE_TEXT_RE);

      const dedupKey = `${manuscriptId.toLowerCase()}::${title.toLowerCase()}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      found.push({
        portalId,
        publisher,
        manuscriptId,
        title,
        journal,
        rawStatus,
        submittedDate: dateMatch ? dateMatch[0] : '',
        detailUrl: link?.href || location.href,
        portalUrl: location.href,
      });
    }

    return found;
  }

  function inferPortalId(host) {
    if (host.endsWith('manuscriptcentral.com')) return 'scholarone';
    if (host.includes('researchexchange.com')) return 'ieee_rex';
    if (host.endsWith('editorialmanager.com')) return 'editorial_manager';
    if (host.includes('springernature.com') || host.includes('nature.com')) return 'springer_snapp';
    if (host.includes('mdpi.com')) return 'mdpi';
    if (host.includes('wiley.com')) return 'wiley';
    if (host.endsWith('peerx-press.org')) return 'aip';
    if (host.endsWith('papercept.net')) return 'papercept';
    if (host.endsWith('paperplaza.net') || host.includes('ifac-sms.org')) return 'paperplaza';
    if (host.endsWith('siam.org')) return 'siam';
    if (host.endsWith('msubmit.net')) return 'agu';
    if (host === 'cms.amss.ac.cn') return 'tcct';
    return 'web';
  }

  function inspectCurrentPage() {
    const elsevier = inspectElsevierSpa();
    if (elsevier) {
      return {
        ok: true,
        url: location.href,
        title: document.title,
        portalId: 'elsevier',
        elsevierUuid: elsevier.elsevierUuid,
        loginRequired: false,
        challengeDetected: false,
        explicitEmpty: false,
        manuscripts: elsevier.manuscripts,
      };
    }

    let manuscripts = [];
    const springer = inspectSpringerNaturePage();
    if (springer !== null) {
      manuscripts = springer;
      if (!manuscripts.length) manuscripts = inspectEmbeddedJsonState();
      if (!manuscripts.length) manuscripts = inspectTablesInDom();
    } else {
      manuscripts = inspectTablesInDom();
      if (!manuscripts.length) manuscripts = inspectEmbeddedJsonState();
      if (!manuscripts.length) manuscripts = inspectSpaSubmissionCards();
    }

    const challengeDetected = !manuscripts.length && detectHumanChallenge();
    const loginRequired = !manuscripts.length && !challengeDetected && detectLoginWall();
    const explicitEmpty = !manuscripts.length && !loginRequired && detectExplicitEmpty();

    return {
      ok: true,
      url: location.href,
      title: document.title,
      portalId: inferPortalId(location.hostname),
      elsevierUuid: null,
      loginRequired,
      challengeDetected,
      explicitEmpty,
      manuscripts,
    };
  }

  // Passive auto-capture when user visits a known publisher dashboard
  function runPassiveCapture() {
    const portalId = inferPortalId(location.hostname);
    if (portalId === 'web' && !location.hostname.includes('track.authorhub.elsevier.com')) return;
    const result = inspectCurrentPage();
    if (result.manuscripts.length > 0) {
      chrome.runtime
        .sendMessage({
          type: 'AP_CAPTURE_PAGE_MANUSCRIPTS',
          portalId: result.portalId,
          pageUrl: result.url,
          pageTitle: cleanTitle(result.title),
          manuscripts: result.manuscripts,
          autoConnectPortal: true,
          silent: true,
        })
        .catch(() => {});
    }
  }

  setTimeout(runPassiveCapture, 2400);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'AP_INSPECT_CURRENT_PAGE') {
      sendResponse(inspectCurrentPage());
      return true;
    }
    return false;
  });
})();
