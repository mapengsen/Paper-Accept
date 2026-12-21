/**
 * Accept paper — Page inspector content script.
 * Runs read-only inspection of the current tab DOM to detect submitted manuscripts
 * (both on known academic portals and arbitrary custom submission systems).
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

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function cleanTitle(rawTitle) {
    return cleanText(rawTitle)
      .replace(/\s*[-–|·:]\s*(?:ScholarOne Manuscripts|Editorial Manager|Author Center|Author Portal|Track your submission|Research Exchange).*$/i, '')
      .trim();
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
        manuscripts: elsevier.manuscripts,
      };
    }

    const manuscripts = inspectTablesInDom();
    return {
      ok: true,
      url: location.href,
      title: document.title,
      portalId: inferPortalId(location.hostname),
      elsevierUuid: null,
      manuscripts,
    };
  }

  // Passive capture when user visits an already-loaded known publisher dashboard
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

  setTimeout(runPassiveCapture, 2200);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'AP_INSPECT_CURRENT_PAGE') {
      sendResponse(inspectCurrentPage());
      return true;
    }
    return false;
  });
})();
