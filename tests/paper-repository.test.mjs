import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PaperRepository, createChromeStorageDriver } from '../src/core/paper-repository.js';
import { EDITORIAL_STAGES } from '../src/core/schema.js';

describe('PaperRepository', () => {
  it('suppresses alerts on initial sync, then records status timeline and changes', async () => {
    const repo = new PaperRepository(createChromeStorageDriver());
    const t0 = Date.UTC(2026, 2, 10);

    const first = await repo.mergeObservedManuscripts(
      'scholarone',
      [
        {
          manuscriptId: 'TPAMI-2026-01-0099',
          title: 'Fast Graph Diffusion',
          journal: 'IEEE TPAMI',
          rawStatus: 'Under Review',
          submittedDate: '2026-03-01',
        },
      ],
      { now: t0 }
    );
    assert.equal(first.isInitialPortalSync, true);
    assert.equal(first.changeEvents.length, 0);

    // Cross-portal sync from IEEE Author Portal with same manuscript ID updates the same record!
    const t1 = Date.UTC(2026, 2, 20);
    const second = await repo.mergeObservedManuscripts(
      'ieee_rex',
      [
        {
          manuscriptId: 'TPAMI-2026-01-0099',
          title: 'Fast Graph Diffusion',
          journal: 'IEEE Transactions on Pattern Analysis and Machine Intelligence',
          rawStatus: 'Major Revision',
          submittedDate: '2026-03-01',
        },
      ],
      { now: t1, isInitialSync: false }
    );

    const papers = await repo.getManuscripts();
    assert.equal(papers.length, 1);
    assert.equal(papers[0].stage, EDITORIAL_STAGES.REVISION);
    assert.equal(papers[0].history.length, 2);
    assert.deepEqual(papers[0].sources.sort(), ['ieee_rex', 'scholarone']);
    assert.equal(second.changeEvents.length, 1);
    assert.equal(second.changeEvents[0].kind, 'status_changed');
  });

  it('links Reject & Resubmit manuscripts automatically when resubmitted with same title', async () => {
    const repo = new PaperRepository(createChromeStorageDriver());
    await repo.mergeObservedManuscripts('scholarone', [
      {
        manuscriptId: 'TNNLS-2025-1001',
        title: 'Adaptive Control for Quadrotors',
        journal: 'IEEE TNNLS',
        rawStatus: 'Reject and Resubmit',
        submittedDate: '2025-11-01',
      },
    ]);

    await repo.mergeObservedManuscripts('scholarone', [
      {
        manuscriptId: 'TNNLS-2026-0210',
        title: 'Adaptive Control for Quadrotors',
        journal: 'IEEE TNNLS',
        rawStatus: 'Under Review',
        submittedDate: '2026-03-10',
      },
    ]);

    const papers = await repo.getManuscripts();
    assert.equal(papers.length, 2);
    const oldPaper = papers.find((p) => p.manuscriptId === 'TNNLS-2025-1001');
    const newPaper = papers.find((p) => p.manuscriptId === 'TNNLS-2026-0210');
    assert.equal(oldPaper.archived, true);
    assert.equal(oldPaper.resubmittedAsId, newPaper.id);
    assert.equal(newPaper.resubmissionOfId, oldPaper.id);
    assert.equal(newPaper.revisionRound, 1);
  });

  it('manages LLM profiles and target venue wishlist cleanly', async () => {
    const repo = new PaperRepository(createChromeStorageDriver());
    const p1 = await repo.upsertLlmProfile({
      name: 'DeepSeek',
      provider: 'deepseek',
      protocol: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      hasApiKey: true,
    });
    const llmState = await repo.getLlmProfiles();
    assert.equal(llmState.activeId, p1.id);
    assert.equal(llmState.profiles.length, 1);

    await repo.saveToVenueWishlist({
      name: 'Pattern Recognition',
      publisher: 'Elsevier',
      guidelinesUrl: 'https://www.sciencedirect.com/journal/pattern-recognition/publish/guide-for-authors',
    });
    const wish = await repo.getVenueWishlist();
    assert.equal(wish.length, 1);
    assert.equal(wish[0].name, 'Pattern Recognition');
  });
});
