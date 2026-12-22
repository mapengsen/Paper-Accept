/**
 * Paper Accept — Offscreen DOM parsing sandbox.
 * Allows the MV3 service worker to extract structured table/anchor data with
 * the browser's native DOMParser when complex HTML pages are fetched.
 */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== 'parser-sandbox') return false;

  if (message.type === 'PARSE_HTML_SUMMARY') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(String(message.html || ''), 'text/html');
      const title = (doc.title || '').trim();
      const links = Array.from(doc.querySelectorAll('a[href]'))
        .slice(0, 200)
        .map((a) => ({
          text: (a.textContent || '').replace(/\s+/g, ' ').trim(),
          href: a.getAttribute('href') || '',
        }));
      const text = (doc.body?.innerText || doc.body?.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 25000);
      sendResponse({ ok: true, title, links, text });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'DOMParser failed' });
    }
    return true;
  }

  return false;
});
