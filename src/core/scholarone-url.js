// ScholarOne routes by journal path. Its root is a redirect to a public
// website, never a usable author dashboard or a login for all journals.
export const SCHOLARONE_SITE_REQUIRED =
  '请填写具体期刊的 ScholarOne 投稿网址，例如 https://mc.manuscriptcentral.com/tpami-cs。';

export function scholarOneTarget(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (/^(?:www\.)?scholarone\.com$/i.test(url.hostname) && url.pathname === '/') {
    return { siteUrl: '' };
  }
  if (!/(^|\.)manuscriptcentral\.com\.?$/i.test(url.hostname)) return null;

  const slug = url.pathname.split('/').find(Boolean);
  const valid = url.protocol === 'https:' && !url.username && !url.password && !url.port
    && /^[a-z0-9-]+\.manuscriptcentral\.com$/i.test(url.hostname)
    && slug && /^[a-z0-9][a-z0-9_.-]*$/i.test(slug);
  // A recognized host with no journal is distinct from an unrelated URL.
  return { siteUrl: valid ? url.origin + '/' + slug : '' };
}

export function needsScholarOneJournal(value, portalId) {
  const target = scholarOneTarget(value);
  return target ? !target.siteUrl : portalId === 'scholarone';
}
