import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseElsevierTrackerPayload } from '../src/connectors/elsevier-hub.js';
import { parseScholarOneDashboard } from '../src/connectors/scholarone-portal.js';
import { parseIeeeRexJson } from '../src/connectors/ieee-author-hub.js';
import { parseMdpiStatusHtml } from '../src/connectors/mdpi-susy.js';
import { parseSnappHtmlCards, parseSnappSubmissions } from '../src/connectors/springer-snapp.js';
import { parseApsStatusHtml } from '../src/connectors/physics-portals.js';
import { scanHtmlForManuscripts } from '../src/connectors/universal-detector.js';
import { EDITORIAL_STAGES } from '../src/core/schema.js';

describe('Publisher connectors & universal table detector', () => {
  it('parses Elsevier tracker JSON with reviewer counts', () => {
    const payload = {
      DocumentTitle: 'Neural Operators for PDEs',
      JournalName: 'Applied Energy',
      PubdNumber: 'APEN-D-26-00412',
      SubmissionDate: 1770681600,
      LatestRevisionNumber: 0,
      ReviewEvents: [
        { Revision: 0, Event: 'REVIEWER_INVITED', Date: 1771000000 },
        { Revision: 0, Event: 'REVIEWER_INVITED', Date: 1771000010 },
        { Revision: 0, Event: 'REVIEWER_ACCEPTED', Date: 1771200000 },
        { Revision: 0, Event: 'REVIEWER_COMPLETED', Date: 1772000000 },
      ],
    };
    const rec = parseElsevierTrackerPayload(payload, '11111111-2222-3333-4444-555555555555');
    assert.equal(rec.journal, 'Applied Energy');
    assert.equal(rec.manuscriptId, 'APEN-D-26-00412');
    assert.deepEqual(rec.reviewCounters, { invited: 2, accepted: 1, completed: 1 });
    assert.equal(rec.stage, EDITORIAL_STAGES.DECISION);
  });

  it('parses ScholarOne author dashboard HTML table', () => {
    const html = `
      <html><head><title>IEEE TPAMI - ScholarOne Manuscripts</title></head>
      <body>
        <table>
          <tr><th>Status</th><th>ID</th><th>Title</th><th>Created</th></tr>
          <tr>
            <td>Awaiting Reviewer Scores<br/>ADM: Smith, Jane<br/>AE: Lee, Alex</td>
            <td>TPAMI-2026-03-0411</td>
            <td><a href="/tpami/view/123">Self-Supervised 3D Reconstruction</a></td>
            <td>12-Mar-2026</td>
          </tr>
        </table>
      </body></html>
    `;
    const rows = parseScholarOneDashboard(html, 'https://mc.manuscriptcentral.com/tpami-cs');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].journal, 'IEEE TPAMI');
    assert.equal(rows[0].manuscriptId, 'TPAMI-2026-03-0411');
    assert.equal(rows[0].stage, EDITORIAL_STAGES.REVIEW);
    assert.equal(rows[0].submittedDate, '2026-03-12');
  });

  it('parses IEEE Research Exchange, MDPI, Springer SNAPP, and APS responses', () => {
    const rex = parseIeeeRexJson({
      submissions: [
        {
          manuscriptId: 'TIP-2026-088',
          title: 'Image Restoration at Scale',
          journalName: 'IEEE TIP',
          status: { label: 'Under Review' },
          submittedDate: '2026-02-15',
        },
      ],
    });
    assert.equal(rex.length, 1);
    assert.equal(rex[0].stage, EDITORIAL_STAGES.REVIEW);

    const mdpi = parseMdpiStatusHtml(`
      <table>
        <tr><th>Manuscript ID</th><th>Journal</th><th>Title</th><th>Status</th><th>Submission Date</th></tr>
        <tr><td>sensors-310022</td><td>Sensors</td><td>Edge Sensing</td><td>Pending major revisions</td><td>2026-03-01</td></tr>
      </table>
    `);
    assert.equal(mdpi.length, 1);
    assert.equal(mdpi[0].stage, EDITORIAL_STAGES.REVISION);

    const snapp = parseSnappSubmissions({
      submissions: [
        {
          id: 'sn-901',
          title: 'Protein Design via Flow Matching',
          journal: { title: 'Nature Communications' },
          currentStage: { name: 'Peer review' },
        },
      ],
    });
    assert.equal(snapp.length, 1);
    assert.equal(snapp[0].journal, 'Nature Communications');
    assert.equal(snapp[0].stage, EDITORIAL_STAGES.REVIEW);

    const aps = parseApsStatusHtml(
      `<table><tr><th>Title</th><td>Quantum Metrology</td></tr><tr><th>Journal</th><td>Physical Review Letters</td></tr><tr><th>Current Status</th><td>With Referees</td></tr></table>`,
      'LX19876'
    );
    assert.equal(aps.manuscriptId, 'LX19876');
    assert.equal(aps.stage, EDITORIAL_STAGES.REVIEW);
  });

  it('extracts manuscripts from arbitrary OJS / Editorial Manager tables via universal detector', () => {
    const html = `
      <html><head><title>Journal of AI Research - Editorial Manager</title></head>
      <body>
        <table>
          <tr><th>Manuscript Number</th><th>Article Title</th><th>Date Submitted</th><th>Current Status</th></tr>
          <tr><td>JAIR-26-44</td><td>Symbolic Planning Agents</td><td>2026-01-22</td><td>Decision in Process</td></tr>
        </table>
      </body></html>
    `;
    const list = scanHtmlForManuscripts(html, { url: 'https://www.editorialmanager.com/jair/' });
    assert.equal(list.length, 1);
    assert.equal(list[0].manuscriptId, 'JAIR-26-44');
    assert.equal(list[0].stage, EDITORIAL_STAGES.DECISION);
  });

  it('extracts Springer Nature submission cards cleanly while ignoring feedback widgets and stepper items', () => {
    const html = `
      <main>
        <article class="submission-card">
          <h3><a href="https://submission.springernature.com/submission-details/c551ec5d-1111-2222-3333-444455556666">Graph Diffusion for Drug Discovery</a></h3>
          <dl><dt>Journal</dt><dd>Nature Communications</dd></dl>
          <ol class="progress-steps">
            <li>Submission received - completed</li>
            <li>Technical check - completed</li>
            <li aria-current="step">With editor - in progress</li>
            <li>Peer review</li>
          </ol>
        </article>
        <div class="feedback-widget">
          <h2>How was your experience today?</h2>
          <span class="u-visually-hidden">An image of a cartoon face that is very unhappy.</span>
        </div>
      </main>
    `;
    const rows = parseSnappHtmlCards(html, 'https://researcher.nature.com/your-submissions');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, 'Graph Diffusion for Drug Discovery');
    assert.equal(rows[0].journal, 'Nature Communications');
    assert.equal(rows[0].rawStatus, 'With editor');
    assert.equal(rows[0].stage, EDITORIAL_STAGES.EDITORIAL);
    assert.equal(rows[0].manuscriptId, 'c551ec5d-1111-2222-3333-444455556666');
  });
});
