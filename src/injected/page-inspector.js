/**
 * Accept paper — Page inspector content script.
 * Runs read-only inspection of the live tab DOM to detect submitted manuscripts
 * across both classic table-based systems (ScholarOne, Editorial Manager, MDPI,
 * PaperCept, OJS) and modern SPA card portals (Springer Nature Research Hub / SNAPP,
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

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function cleanTitle(rawTitle) {
    return cleanText(rawTitle)
      .replace(/\s*[-–|·:]\s*(?:ScholarOne Manuscripts|Editorial Manager|Author Center|Author Portal|Track your submission|Research Exchange|Springer Nature|Your submissions|Nature).*$/i, '')
      .trim();
  }

  function detectLoginWall() {
    const url = location.href;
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
      if (table.querySelector('table')) continue;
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

  /**
   * Inspects embedded JSON state (Next.js __NEXT_DATA__, Remix/Nuxt/React JSON)
   * commonly used by Springer Nature SNAPP, Wiley Author Services, and IEEE ReX.
   */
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
            if (typeof title === 'string' && title.length >= 6 && typeof status === 'string' && STATUS_TEXT_RE.test(status)) {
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
   * Extracts manuscripts rendered as SPA cards / list items (Springer Nature
   * researcher.nature.com/your-submissions, SNAPP, Wiley, IEEE Author Portal, OJS).
   */
  function inspectSpaSubmissionCards() {
    const portalId = inferPortalId(location.hostname);
    const publisherMap = {
      springer_snapp: 'Springer Nature',
      wiley: 'Wiley',
      ieee_rex: 'IEEE',
      mdpi: 'MDPI',
    };
    const publisher = publisherMap[portalId] || '';
    const found = [];
    const seen = new Set();

    // 1) Look for explicit submission-detail anchors first (very accurate on SNAPP / Wiley / ReX)
    const linkSelectors = [
      'a[href*="/submission-details/"]',
      'a[href*="/submissions/"]',
      'a[href*="/submission/"]',
      'a[href*="/manuscript/"]',
      'a[href*="/submit-revision/"]',
    ];
    const anchors = Array.from(document.querySelectorAll(linkSelectors.join(',')));
    const candidateContainers = new Set();

    for (const a of anchors) {
      const card = a.closest('article, li, [role="listitem"], [class*="card" i], [class*="submission" i], [class*="item" i], section') || a.parentElement;
      if (card && card !== document.body && card !== document.documentElement) {
        candidateContainers.add(card);
      }
    }

    // 2) Also scan semantic card/list elements containing status phrases
    const genericNodes = document.querySelectorAll(
      'article, [data-testid*="submission" i], [data-testid*="manuscript" i], [class*="submission-card" i], [class*="manuscript-card" i], [class*="submission-item" i], [class*="c-card" i], main li'
    );
    for (const node of genericNodes) {
      candidateContainers.add(node);
    }

    for (const card of candidateContainers) {
      // Skip large wrapper containers that hold multiple sibling cards
      if (card.querySelectorAll('article, [class*="submission-card" i], [class*="c-card" i]').length > 1) {
        continue;
      }

      const rawLines = String(card.innerText || card.textContent || '')
        .split('\n')
        .map((l) => cleanText(l))
        .filter(Boolean);
      const joined = rawLines.join(' ');
      if (joined.length < 18 || joined.length > 2600) continue;

      const statusMatch = joined.match(STATUS_TEXT_RE);
      const link = card.querySelector('a[href*="/submission"], a[href*="/manuscript"], a[href]');
      if (!statusMatch && !link?.href?.includes('submission-details')) continue;

      // Pick the best heading / title line
      const headingEl = card.querySelector('h1, h2, h3, h4, [data-testid*="title" i], [class*="title" i], a[href*="/submission"]');
      let title = cleanText(headingEl?.textContent || '');
      if (!title || /^(?:view|track|continue|details|submission details|open|submit)/i.test(title)) {
        title = rawLines.find(
          (line) => line.length >= 12 && !STATUS_TEXT_RE.test(line) && !DATE_TEXT_RE.test(line) && !/^(?:submission\s+id|journal|status|submitted|updated)/i.test(line)
        ) || '';
      }
      if (!title || title.length < 4) continue;

      // Extract status from dedicated badge or matching line
      const statusEl = card.querySelector('[data-testid*="status" i], [data-testid*="stage" i], [class*="status" i], [class*="stage" i], [class*="badge" i], [class*="pill" i], [class*="tag" i]');
      const statusLine = cleanText(statusEl?.textContent || '')
        || rawLines.find((line) => STATUS_TEXT_RE.test(line) && line.length <= 120)
        || (statusMatch ? statusMatch[0] : 'Submitted');

      // Extract journal name
      const journalEl = card.querySelector('[data-testid*="journal" i], [class*="journal" i], [class*="publication" i]');
      let journal = cleanText(journalEl?.textContent || '');
      if (!journal) {
        const jMatch = joined.match(/(?:Journal|Submitted to|Publication)[:\s]+([^\n|·]{3,120})/i);
        if (jMatch) journal = cleanText(jMatch[1]);
      }
      if (!journal) {
        journal = rawLines.find(
          (line) => line !== title
            && line !== statusLine
            && line.length >= 3
            && line.length <= 95
            && !DATE_TEXT_RE.test(line)
            && !UUID_RE.test(line)
            && !/^(?:view|track|details|actions|continue|submission id|manuscript id|status)/i.test(line)
        ) || publisher || cleanTitle(document.title) || location.hostname;
      }

      // Extract ID (UUID or publisher manuscript code)
      const hrefUuid = link?.href?.match(UUID_RE)?.[0] || '';
      const idMatch = joined.match(/(?:Submission\s*ID|Manuscript\s*(?:ID|Number|#))[:\s#]*([A-Z0-9-]{5,40})/i)
        || joined.match(/\b([A-Z]{2,10}[-_]\d{2,4}[-_][A-Z0-9-]{2,14})\b/);
      const manuscriptId = idMatch?.[1] || (hrefUuid ? hrefUuid.slice(0, 8) : '');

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
        rawStatus: statusLine,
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

    let manuscripts = inspectTablesInDom();
    if (!manuscripts.length) {
      manuscripts = inspectEmbeddedJsonState();
    }
    if (!manuscripts.length) {
      manuscripts = inspectSpaSubmissionCards();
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
