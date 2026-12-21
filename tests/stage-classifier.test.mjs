import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyEditorialStage,
  daysElapsedSince,
  isRejectAndResubmit,
  normalizeDateIso,
  parseReviewCounters,
} from '../src/core/stage-classifier.js';
import { EDITORIAL_STAGES } from '../src/core/schema.js';

describe('stage-classifier', () => {
  it('classifies diverse publisher status labels accurately', () => {
    assert.equal(classifyEditorialStage('Submitted to Journal'), EDITORIAL_STAGES.SUBMITTED);
    assert.equal(classifyEditorialStage('With Editor'), EDITORIAL_STAGES.EDITORIAL);
    assert.equal(classifyEditorialStage('Awaiting Admin Processing'), EDITORIAL_STAGES.EDITORIAL);
    assert.equal(classifyEditorialStage('Under Review'), EDITORIAL_STAGES.REVIEW);
    assert.equal(classifyEditorialStage('Awaiting Reviewer Scores'), EDITORIAL_STAGES.REVIEW);
    assert.equal(classifyEditorialStage('Required Reviews Completed'), EDITORIAL_STAGES.DECISION);
    assert.equal(classifyEditorialStage('Decision in Process'), EDITORIAL_STAGES.DECISION);
    assert.equal(classifyEditorialStage('Awaiting EIC Decision'), EDITORIAL_STAGES.DECISION);
    assert.equal(classifyEditorialStage('Major Revision'), EDITORIAL_STAGES.REVISION);
    assert.equal(classifyEditorialStage('Reject and Resubmit'), EDITORIAL_STAGES.REVISION);
    assert.equal(classifyEditorialStage('Accept with Minor Revisions'), EDITORIAL_STAGES.REVISION);
    assert.equal(classifyEditorialStage('Accept'), EDITORIAL_STAGES.ACCEPTED);
    assert.equal(classifyEditorialStage('In Production'), EDITORIAL_STAGES.ACCEPTED);
    assert.equal(classifyEditorialStage('Rejected'), EDITORIAL_STAGES.REJECTED);
    assert.equal(classifyEditorialStage('Desk Reject'), EDITORIAL_STAGES.REJECTED);
    assert.equal(classifyEditorialStage('Withdrawn by Author'), EDITORIAL_STAGES.WITHDRAWN);
    assert.equal(classifyEditorialStage('外审中'), EDITORIAL_STAGES.REVIEW);
    assert.equal(classifyEditorialStage('已录用'), EDITORIAL_STAGES.ACCEPTED);
    assert.equal(classifyEditorialStage('大修返修'), EDITORIAL_STAGES.REVISION);
  });

  it('detects Reject & Resubmit phrases', () => {
    assert.equal(isRejectAndResubmit('Reject and Resubmit'), true);
    assert.equal(isRejectAndResubmit('Rejected - Encouraged to Resubmit'), true);
    assert.equal(isRejectAndResubmit('拒稿重投'), true);
    assert.equal(isRejectAndResubmit('Rejected'), false);
  });

  it('normalizes academic portal dates to ISO YYYY-MM-DD', () => {
    assert.equal(normalizeDateIso('14-Mar-2026'), '2026-03-14');
    assert.equal(normalizeDateIso('March 5, 2026'), '2026-03-05');
    assert.equal(normalizeDateIso('2026/11/09'), '2026-11-09');
    assert.equal(normalizeDateIso('2026年8月3日'), '2026-08-03');
    assert.equal(normalizeDateIso('24/09/2026'), '2026-09-24');
    assert.equal(normalizeDateIso(1773446400), '2026-03-14');
  });

  it('parses Elsevier-style review counters and elapsed days', () => {
    const counters = parseReviewCounters('Invited: 6, Accepted: 3, Completed: 2');
    assert.deepEqual(counters, { invited: 6, accepted: 3, completed: 2 });

    const ratio = parseReviewCounters('2 of 3 reviews completed');
    assert.deepEqual(ratio, { completed: 2, accepted: 3 });

    const now = Date.UTC(2026, 2, 24);
    assert.equal(daysElapsedSince('2026-03-14', now), 10);
  });
});
