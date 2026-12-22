/**
 * Paper Accept — Page inspector content script.
 * Runs read-only inspection of the live tab DOM to detect submitted manuscripts
 * across classic table-based systems (ScholarOne, Editorial Manager, MDPI,
 * PaperCept, OJS) and modern SPA portals (Springer Nature Research Hub / SNAPP,
 * Wiley Author Services, IEEE Author Portal, Elsevier Track).
 */

(() => {
  if (globalThis.__apPageInspectorLoaded === chrome.runtime) return;
  globalThis.__apPageInspectorLoaded = chrome.runtime;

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

  function snappLinkId(link) {
    // A survey URL may contain the complete submission URL as a parameter.
    if (link.protocol !== 'https:' || !/^(?:submission\.springernature\.com|researcher\.nature\.com|track\.springernature\.com)$/i.test(link.hostname)) return '';
    const id = link.pathname.match(/^\/(?:submission-details|submit-revision|submissions?)\/([^/]+)(?:\/|$)/i)?.[1];
    return id?.length === 36 && UUID_RE.test(id) ? id.toLowerCase() : '';
  }

  function isSnappTitle(text) {
    return !isInvalidTitleCandidate(text)
      && !/^(?:track your submissions?|view submission details\b.*|your submission|submission progress|progress so far of your submission|you have an editor assessing your submission|need help\??|with editor|technical check|under review|peer review)$/i.test(text);
  }

  function readSnappCard(card, id, url, isDetail) {
    const lines = getVisibleLines(card);
    const kv = extractCardKeyValues(card, lines);
    // The dashboard itself is a list. Only exclude headings in the stepper,
    // not the manuscript heading nested in the outer <li>.
    const headings = Array.from(card.querySelectorAll(
      'h1, h2, h3, h4, h5, h6, [data-testid*="title" i], [class*="title" i], a[href]'
    )).filter((el) => !isInsideNoise(el) && !el.closest('#progress-dropdown, [aria-current="step"]')
      && (el.tagName !== 'A' || snappLinkId(el) === id));
    const title = [kv['manuscript title'], kv['article title'], kv.title,
      ...headings.map((el) => cleanText(el.textContent))].find(isSnappTitle);
    if (!title) return null;

    // In the unlabelled metadata list the journal immediately precedes
    // "<uuid> | v.1.1". The corresponding author comes before the journal.
    const items = Array.from(card.querySelectorAll('li')).filter((li) => !li.querySelector('li') && !isInsideNoise(li));
    const idItem = items.find((li) => li.textContent.toLowerCase().includes(id));
    const prior = cleanText(idItem?.previousElementSibling?.textContent);
    const journal = kv.journal || kv['submitted to'] || kv.publication
      || cleanText(card.querySelector('[data-testid*="journal" i], [class*="journal" i], [class*="publication" i]')?.textContent)
      || (prior && !/author\s*:/i.test(prior) && prior !== title ? prior : '')
      || (isDetail && document.title.match(/^Submission Details\s*:\s*(.+)/i)?.[1])
      || 'Springer Nature';

    const current = items.find((li) => li.matches('[aria-current="step"], [aria-current="true"]'))
      || items.find((li) => /[-–—:]\s*in progress$/i.test(cleanText(li.textContent)));
    const badge = card.querySelector('[data-testid*="status" i], [class*="status-badge" i], [class*="submission-status" i]');
    const status = cleanText(current?.textContent).replace(STEPPER_SUFFIX_RE, '')
      || [kv['current status'], kv.status, kv.stage, cleanText(badge?.textContent)]
        .find((s) => s && s.length < 90 && STATUS_TEXT_RE.test(s));
    const time = card.querySelector('time');
    return {
      portalId: 'springer_snapp', publisher: 'Springer Nature', manuscriptId: id,
      title, journal, rawStatus: status || 'Submitted', statusIsFallback: !status,
      submittedDate: kv['submitted on'] || kv['date submitted'] || kv['submission date'] || '',
      statusDate: kv['last updated'] || kv['updated on'] || time?.dateTime || cleanText(time?.textContent),
      detailUrl: url, portalUrl: 'https://researcher.nature.com/your-submissions',
    };
  }

  function inspectSpringerNaturePage() {
    const root = document.querySelector('main, [role="main"], #main') || document.body;
    if (!root || !/^(?:submission\.springernature\.com|researcher\.nature\.com|track\.springernature\.com)$/i.test(location.hostname)) return [];
    const pageId = snappLinkId(location);
    if (pageId) {
      const detail = readSnappCard(root, pageId, location.href, true);
      if (!detail) return [];
      detail.portalHistory = Array.from(document.querySelectorAll('#submission-history-modal li time'), (time) => {
        const walker = document.createTreeWalker(time.closest('li'), NodeFilter.SHOW_TEXT);
        const parts = [];
        while (walker.nextNode() && !time.contains(walker.currentNode)) parts.push(walker.currentNode.nodeValue);
        const rawStatus = cleanText(parts.join(' ')).replace(/\s+on$/i, '');
        return { rawStatus, date: time.dateTime || cleanText(time.textContent) };
      });
      return [detail];
    }

    const links = Array.from(root.querySelectorAll('a[href]')).filter((a) => snappLinkId(a) && !isInsideNoise(a));
    const records = new Map();
    for (const link of links) {
      const id = snappLinkId(link);
      if (records.has(id)) continue;
      let card = link.parentElement;
      let record;
      while (card && root.contains(card)) {
        if (links.some((a) => snappLinkId(a) !== id && card.contains(a))) break;
        record = readSnappCard(card, id, link.href, false) || record;
        if (record && card.matches('article, li, [class*="submission-card" i]')) break;
        card = card.parentElement;
      }
      if (record) records.set(id, record);
    }
    if (records.size) return Array.from(records.values());
    if (!/^\/(?:your-submissions|submissions)?\/?$/i.test(location.pathname)) return [];
    return [...inspectEmbeddedJsonState(), ...inspectTablesInDom()]
      .filter((row) => row.manuscriptId && isSnappTitle(row.title));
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
    if (host === 'arxiv.org' && /^\/user(?:\/|$)/.test(location.pathname)) return 'arxiv';
    if (host === 'submit.biorxiv.org') return 'biorxiv';
    if (host.endsWith('manuscriptcentral.com')) return 'scholarone';
    if (host.includes('researchexchange.com')) return 'ieee_rex';
    if (host.endsWith('editorialmanager.com')) return 'editorial_manager';
    if (/^mts-(?!common\.|spd\.)[a-z0-9-]+\.nature\.com$/i.test(host)) return 'nature_mts';
    if (host.endsWith('.springernature.com') || host.endsWith('.nature.com')) return 'springer_snapp';
    if (host.includes('mdpi.com')) return 'mdpi';
    if (host.includes('wiley.com')) return 'wiley';
    if (host.endsWith('peerx-press.org')) return 'aip';
    if (host.endsWith('papercept.net') || host === 'css.paperplaza.net') return 'papercept';
    if (host.endsWith('paperplaza.net') || host.includes('ifac-sms.org')) return 'paperplaza';
    if (host.endsWith('siam.org')) return 'siam';
    if (host.endsWith('msubmit.net') || host === 'aguadvances-submit.agu.org') return 'agu';
    if (host === 'cms.amss.ac.cn') return 'tcct';
    return 'web';
  }

  function mtsTables(doc) {
    const tables = [];
    const field = /^(?:current\s+)?(?:(?:manuscript|paper|article|submission|tracking|ms\.?|editorial|review|revision)\s*)?(?:title|status|stage|decision|number|id|no\.?|#|date|date submitted|submitted(?: on)?|date received|received|last updated|last modified|status date|date of (?:last )?decision)\s*:?$/i;
    for (const table of doc.querySelectorAll('table')) {
      if (table.closest('nav, footer')) continue;
      const rows = Array.from(table.rows, (row) =>
        Array.from(row.cells, (cell) => cell.querySelector?.('table') ? '' : cleanText(cell.textContent)));
      if (rows.some(([label, date]) => /^stage$/i.test(label) && /^start date$/i.test(date))) {
        tables.push(rows.map((row) => row.slice(0, 2)));
        continue;
      }
      if (rows.some((row) => row.some((cell) => /^(?:reviewer tasks|review assignments|manuscripts to review|review due date|reviewer role)$/i.test(cell)))) continue;
      const header = rows.find((row) => row.filter((text) => field.test(text)).length >= 3);
      // Do not pass the abstract, author addresses or file links to the worker.
      if (header) tables.push(rows.map((row) => row.map((text, i) => field.test(header[i]) ? text : '')));
      else {
        const fields = rows.filter(([label]) => field.test(label));
        if (fields.length) tables.push(fields);
      }
    }
    const dl = Array.from(doc.querySelectorAll('dt'), (dt) =>
      [cleanText(dt.textContent), cleanText(dt.nextElementSibling?.textContent)]).filter(([label]) => field.test(label));
    if (dl.some(([label]) => /title\s*:?$/i.test(label))) tables.push(dl);
    return tables;
  }

  // Read only the selected journal's author folder and View Manuscript pages.
  // Keep session URLs inside this tab. Never click or navigate a user's tab.
  async function readMtsDocument(link) {
    try {
      const href = link.getAttribute('href');
      if (!href || href.trim().startsWith('#')) return null;
      const url = new URL(href, location.href);
      if (url.origin !== location.origin || url.protocol !== 'https:' || url.username || url.password
          || url.pathname !== '/cgi-bin/main.plex' || !url.search || url.href === location.href) return null;
      const response = await fetch(url.href, {
        credentials: 'same-origin', mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok || !/text\/html/i.test(response.headers.get('content-type') || '')) return null;
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (doc.querySelector('input[type="password"], iframe[src*="captcha"], .g-recaptcha')) return null;
      for (const el of doc.querySelectorAll('script, style, noscript')) el.remove();
      return doc;
    } catch {
      return null;
    }
  }

  async function mtsDetailTables(doc, expectedId) {
    const tables = mtsTables(doc);
    const getId = (rows) => rows.flat().find(([label]) => /^manuscript\s*(?:#|id|number|no\.?)\s*:?$/i.test(label))?.[1]?.toUpperCase();
    const id = getId(tables);
    if (!id || (expectedId && id !== expectedId)) return tables;
    if (tables.some((rows) => rows.some(([label, date]) => /^stage$/i.test(label) && /^start date$/i.test(date)))) return tables;
    const check = Array.from(doc.querySelectorAll('a[href]')).find((a) => /^check status$/i.test(cleanText(a.textContent)));
    if (!check) return tables;
    const status = await readMtsDocument(check);
    if (!status) return tables;
    const checked = mtsTables(status);
    return getId(checked) === id ? [...tables, ...checked] : tables;
  }

  async function inspectNatureMts(readDetails) {
    if (detectLoginWall() || detectHumanChallenge() || location.protocol !== 'https:') return [];
    let doc = document;
    let text = cleanText(doc.body?.innerText);
    if (readDetails && /\bAuthor Tasks\b/i.test(text)) {
      const folder = Array.from(doc.querySelectorAll('a[href]')).find((a) =>
        /^live manuscripts(?:\s*\(\s*\d+\s*\))?$/i.test(cleanText(a.textContent)));
      if (folder) {
        doc = await readMtsDocument(folder) || document;
        if (doc !== document) text = cleanText(doc.body?.textContent);
      }
    }
    const tables = await mtsDetailTables(doc);
    const live = [];
    if (/\blive manuscripts\b/i.test(text) && !/\b(?:reviewer tasks|review assignments|manuscripts to review)\b/i.test(text)) {
      for (const link of doc.querySelectorAll('a[href]')) {
        const label = cleanText(link.textContent);
        const id = label.match(/^view manuscript\s*#\s*([a-z][a-z0-9]*-(?=[\w./-]*\d)[\w./-]{2,64})(?:\s+\d{1,5}\s+days?)?$/i)?.[1];
        if (!id) continue;
        const details = await readMtsDocument(link);
        live.push({ label, tables: details ? await mtsDetailTables(details, id.toUpperCase()) : [] });
      }
    }
    if (!tables.length && !live.length) return [];
    const result = await chrome.runtime.sendMessage({ type: 'AP_PARSE_MTS_TABLES', tables, live });
    return result?.manuscripts || [];
  }

  async function inspectCurrentPage(readDetails = false) {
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
    const portalId = inferPortalId(location.hostname);
    if (portalId === 'arxiv' || portalId === 'biorxiv') {
      const tables = Array.from(document.querySelectorAll('table'), (table) =>
        Array.from(table.rows, (row) => Array.from(row.cells, (cell) =>
          cell.querySelector('table') ? '' : cleanText(cell.textContent).slice(0, 1001)))
      ).filter((rows) => rows.some((r) => r.some((s) => /^(?:(?:manuscript|article|paper|submission) )?title\s*:?$/i.test(s))));
      if (tables.length) {
        const result = await chrome.runtime.sendMessage({ type: 'AP_PARSE_PREPRINT_TABLES', tables });
        manuscripts = result?.manuscripts || [];
      }
    } else if (portalId === 'nature_mts') {
      manuscripts = await inspectNatureMts(readDetails);
    } else if (portalId === 'springer_snapp') {
      manuscripts = inspectSpringerNaturePage();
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
      url: portalId === 'arxiv' ? location.origin + '/user/' :
        ['nature_mts', 'biorxiv'].includes(portalId) ? location.origin + '/' : location.href,
      title: document.title,
      portalId,
      elsevierUuid: null,
      loginRequired,
      challengeDetected,
      explicitEmpty,
      manuscripts,
    };
  }

  // Passive auto-capture when user visits a known publisher dashboard
  async function runPassiveCapture() {
    const portalId = inferPortalId(location.hostname);
    if (portalId === 'web' && !location.hostname.includes('track.authorhub.elsevier.com')) return;
    const result = await inspectCurrentPage();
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

  setTimeout(() => runPassiveCapture().catch(() => {}), 2400);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'AP_INSPECT_CURRENT_PAGE') {
      inspectCurrentPage(true).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    }
    return false;
  });
})();
