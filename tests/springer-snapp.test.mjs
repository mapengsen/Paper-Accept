import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSnappHtmlCards, parseSnappSubmissions, syncSnappAccount } from '../src/connectors/springer-snapp.js';
import { EDITORIAL_STAGES, STORAGE_KEYS } from '../src/core/schema.js';
import { PaperRepository } from '../src/core/paper-repository.js';
import { renderManuscriptsMarkdown } from '../src/core/archive-codec.js';

const portalId = 'springer_snapp';
const dashboard = 'https://submission.springernature.com/your-submissions';
const id = '12345678-aaaa-bbbb-cccc-000000000001';
const otherId = '12345678-aaaa-bbbb-cccc-000000000002';
const url = 'https://submission.springernature.com/submission-details/' + id;
const survey = 'https://www.surveymonkey.co.uk/r/test?location=' + url;
const title = 'Planning & learning in complex systems';
const feedback = `
  <section id="feedback"><h2>How was your experience today?</h2>
    <span class="visually-hidden">An image of a cartoon face that is very unhappy.</span>
    <a href="${survey}">Give feedback</a>
  </section>`;

function card(uuid, heading, journal) {
  return `<li><div><h3>${heading}</h3>
    <ul><li>Corresponding Author: A. Example</li><li>${journal}</li><li>${uuid} | v.1.1</li></ul>
    <a href='/submission-details/${uuid}'>View submission details <span class="sr-only">${heading}</span></a>
    </div><div>Your submission has passed technical checks<time>16 December 2026</time></div>
  </li>`;
}

const list = `<main><h1>Your submissions</h1><div><h2>Track your submissions</h2>
  <ul>${card(id, 'Planning &amp; learning in <em>complex</em> systems', 'Genome Biology')}</ul>
  ${feedback}</div></main>`;
const detail = `<title>Submission Details : Genome Biology</title>
  <main><h1>Submission Details</h1><div>Last update: <time>16 December 2026</time></div>
    <h2>You have an editor assessing your submission</h2>
    <ol id="progress-dropdown">
      <li>Technical check<span>- done</span></li>
      <li><span>With editor</span><span class="u-visually-hidden">- in progress</span></li>
      <li>Peer review</li>
    </ol>
    <h2>Your submission</h2>
    <dl id="info-dropdown"><dt>Title</dt><dd>${title}</dd><dt>Journal</dt><dd>Genome Biology</dd>
      <dt>Submission ID</dt><dd>${id}</dd></dl>
    ${feedback}
  </main><dialog id="submission-history-modal">
    <h2>Submission status history</h2>
    <ul>
      <li><span>Submission received</span><span>on</span><time>14 December 2026</time></li>
      <li><span>Amendment requested</span> on <time>15 December 2026</time></li>
      <li><span>Editor assigned</span><span>on</span><time>16 December 2026</time></li>
    </ul>
  </dialog>`;

describe('Springer Nature SNAPP', () => {
  it('keeps the paper heading and journal inside nested lists, ignoring survey URLs', () => {
    const rows = parseSnappHtmlCards(list, dashboard);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].manuscriptId, id);
    assert.equal(rows[0].title, title);
    assert.equal(rows[0].journal, 'Genome Biology');
    assert.equal(rows[0].detailUrl, url);
    assert.equal(rows[0].statusIsFallback, true);
    assert.deepEqual(parseSnappHtmlCards(feedback, dashboard), []);
    assert.deepEqual(parseSnappHtmlCards('<h2>Track your submissions</h2><a href="' + url + '">View submission details</a>'), []);
  });

  it('distinguishes two real submissions even with the same UUID prefix', () => {
    const rows = parseSnappHtmlCards('<main><ul>' + card(id, title, 'Genome Biology')
      + card(otherId, 'Another paper', 'Nature Methods') + '</ul></main>', dashboard);
    assert.deepEqual(rows.map((r) => [r.manuscriptId, r.title, r.journal]), [
      [id, title, 'Genome Biology'], [otherId, 'Another paper', 'Nature Methods'],
    ]);
  });

  it('reads the current split step and the labelled title even when there is a feedback form', () => {
    const rows = parseSnappHtmlCards(detail, url);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, title);
    assert.equal(rows[0].rawStatus, 'With editor');
    assert.equal(rows[0].stage, EDITORIAL_STAGES.EDITORIAL);
    assert.equal(rows[0].statusDate, '2026-12-16');
    assert.equal(rows[0].submittedDate, null);
  });

  it('resolves a missing title and the actual workflow step via the matching detail page', async () => {
    const visited = [];
    const fetchImpl = async (target) => {
      visited.push(target);
      return new Response(target === dashboard ? list.replace(/<h3>.*?<\/h3>/, '') : detail);
    };
    const rows = await syncSnappAccount({ siteUrl: dashboard }, { fetchImpl });
    assert.deepEqual(visited, [dashboard, url]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, title);
    assert.equal(rows[0].journal, 'Genome Biology');
    assert.equal(rows[0].rawStatus, 'With editor');
  });

  it('rejects page labels, feedback and missing IDs in embedded data', () => {
    const records = parseSnappSubmissions({ submissions: [
      { title: 'Track your submissions', id },
      { title: 'View submission details', id },
      { title: 'How was your experience today?', url: survey, id: '12345678' },
      { title: '- in progress', status: 'With editor' },
      { title: 'Other page link', status: 'Submitted' },
      { title: 'Track your submissions', articleTitle: title, id: '12345678', url, status: { label: 'With editor' } },
    ] });
    assert.equal(records.length, 1);
    assert.equal(records[0].manuscriptId, id);
    assert.equal(records[0].title, title);
    assert.equal(records[0].rawStatus, 'With editor');
  });

  it('uses official history for submission dates and exports, preserving local observations separately', async () => {
    const repo = new PaperRepository();
    const rows = parseSnappHtmlCards(detail, url);
    await repo.mergeObservedManuscripts(portalId, rows);
    await repo.mergeObservedManuscripts(portalId, rows);
    await repo.mergeObservedManuscripts(portalId, parseSnappHtmlCards(list, dashboard));
    const [paper] = await repo.getManuscripts();
    assert.equal(paper.submittedDate, '2026-12-14');
    assert.equal(paper.statusDate, '2026-12-16');
    assert.equal(paper.history.length, 1);
    assert.deepEqual(paper.portalHistory, [
      { date: '2026-12-14', rawStatus: 'Submission received', stage: EDITORIAL_STAGES.SUBMITTED },
      { date: '2026-12-15', rawStatus: 'Amendment requested', stage: EDITORIAL_STAGES.REVISION },
      { date: '2026-12-16', rawStatus: 'Editor assigned', stage: EDITORIAL_STAGES.EDITORIAL },
    ]);
    assert.match(renderManuscriptsMarkdown([paper]), /2026-12-14.*Submission received/);
    assert.equal((await repo.getUnreadChanges()).length, 0);
  });

  it('repairs legacy records without deleting other manuscripts, notes, history or real alerts', async () => {
    const repo = new PaperRepository();
    const legacy = { portalId, journal: 'Genome Biology', rawStatus: 'Submitted', detailUrl: url };
    const noise = [
      { ...legacy, id: 'survey', title: 'How was your experience today?', journal: 'An image of a cartoon face that is very unhappy.', manuscriptId: '12345678', detailUrl: survey },
      { ...legacy, id: 'step', title: '- in progress', journal: 'Springer Nature', rawStatus: 'With editor' },
    ];
    await repo.saveManuscripts([...noise, {
      ...legacy, id: 'paper', title: 'Track your submissions', manuscriptId: id, notes: 'Keep this',
      dedupKey: 'id::genomebiology::' + id.toUpperCase(), history: [{ rawStatus: 'Submitted' }],
    }]);
    await repo.driver.set({ [STORAGE_KEYS.UNREAD_CHANGES]: [
      { manuscriptKey: 'survey' }, { manuscriptKey: 'step' }, { manuscriptKey: 'paper' },
    ] });
    assert.equal((await repo.getManuscripts()).length, 1);
    assert.deepEqual(await repo.getUnreadChanges(), [{ manuscriptKey: 'paper' }]);
    const rows = parseSnappHtmlCards(detail, url);
    const result = await repo.mergeObservedManuscripts(portalId, [...noise, ...rows, ...rows], { isInitialSync: false });
    assert.deepEqual(result.changeEvents.map((ev) => ev.kind), ['status_changed']);
    const next = await repo.mergeObservedManuscripts(portalId, [
      { ...parseSnappHtmlCards(list, dashboard)[0], journal: 'Springer Nature', manuscriptId: id.slice(0, 8) },
      { ...legacy, title: 'Track your submissions', manuscriptId: id },
    ]);
    assert.deepEqual(next.changeEvents, []);
    const saved = await repo.getManuscripts();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].id, 'paper');
    assert.equal(saved[0].notes, 'Keep this');
    assert.equal(saved[0].manuscriptId, id);
    assert.equal(saved[0].title, title);
    assert.equal(saved[0].journal, 'Genome Biology');
    assert.equal(saved[0].statusDate, '2026-12-16');
    assert.deepEqual(saved[0].history.map((ev) => ev.rawStatus), ['Submitted', 'With editor']);
    assert.equal((await repo.getSyncState()).portals[portalId].count, 1);
    assert.deepEqual((await repo.exportSnapshot())[STORAGE_KEYS.SNAPP_LEGACY_ARTIFACTS], noise);

    await repo.addManualManuscript({ title: 'How was your experience today?', journal: 'Survey Methods' });
    await repo.mergeObservedManuscripts(portalId, [{ ...rows[0], manuscriptId: otherId, detailUrl: url.replace(id, otherId) }]);
    assert.equal((await repo.getManuscripts()).length, 3);
  });
});
