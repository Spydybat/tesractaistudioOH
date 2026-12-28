import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePoolDistribution,
  calculateViewTypeEarnings,
  canModifyCampaignAssets,
  canPublishCampaign,
  canRecordSnapshotDay,
  canTransitionWithdrawal,
  canonicalizeVideoUrl,
  computeCampaignFieldDiff,
  computeChronologicalSnapshotMetrics,
  computeFraudAnomalySummary,
  evaluatePoolDistributionReadiness,
  evaluatePublicCampaignVisibility,
  findDuplicateSubmissionByCanonicalUrl,
  getAllowedWithdrawalActions,
  getFinalizeEligibility,
  isActiveCampaignStatus,
  isAllowedCampaignAssetUpload,
  isApprovedForPublicVisibility,
  isDemoSeedEnabled,
  isSnapshotLate,
  resolveProductionBaseUrl,
  resolvePublicCampaignPath,
  resolveRequiredVerificationDays,
} from './domain';

test('computeCampaignFieldDiff records only actually changed fields with previous and new values', () => {
  const before = {
    title: 'Podcast Launch',
    totalBudget: '50000.00',
    rules: 'Keep watermark',
    allowedPlatforms: ['instagram', 'youtube'],
    featured: false,
  };
  const patch = {
    title: 'Podcast Launch',
    totalBudget: '75000.00',
    rules: 'Keep watermark and tag brand',
    allowedPlatforms: ['instagram', 'youtube'],
    featured: true,
    prohibitedRules: undefined,
  };

  const diff = computeCampaignFieldDiff(before, patch);
  assert.deepEqual(Object.keys(diff).sort(), ['featured', 'rules', 'totalBudget']);
  assert.deepEqual(diff['totalBudget'], { from: '50000.00', to: '75000.00' });
  assert.deepEqual(diff['rules'], { from: 'Keep watermark', to: 'Keep watermark and tag brand' });
  assert.deepEqual(diff['featured'], { from: false, to: true });
});

test('isActiveCampaignStatus requires published status and non-past endDate', () => {
  const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const past = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  assert.equal(isActiveCampaignStatus({ status: 'published', endDate: future }), true);
  assert.equal(isActiveCampaignStatus({ status: 'published', endDate: past }), false);
  assert.equal(isActiveCampaignStatus({ status: 'paused', endDate: future }), false);
  assert.equal(isActiveCampaignStatus({ status: 'archived', endDate: future }), false);
});

test('calculateViewTypeEarnings enforces min threshold, per-clip cap, and remaining budget', () => {
  const under = calculateViewTypeEarnings({
    views: 500,
    rewardRate: 100,
    viewRateUnit: 1000,
    minViewsThreshold: 1000,
  });
  assert.equal(under.eligible, false);
  assert.equal(under.finalEarnings, 0);

  const capped = calculateViewTypeEarnings({
    views: 100000,
    rewardRate: 100,
    viewRateUnit: 1000,
    maxPayoutPerClip: 5000,
    remainingBudget: 3200,
  });
  assert.equal(capped.eligible, true);
  assert.equal(capped.finalEarnings, 3200);
  assert.equal(capped.capApplied, 'budget_cap');
});

test('calculatePoolDistribution allocates proportionally without using cpmRate', () => {
  const dist = calculatePoolDistribution({
    totalPool: 10000,
    allocationMethod: 'proportional',
    entries: [
      { submissionId: 1, clipperId: 1, eligibleViews: 75000 },
      { submissionId: 2, clipperId: 2, eligibleViews: 25000 },
    ],
  });
  assert.equal(dist.error, null);
  assert.equal(dist.payouts[0]?.finalReward, 7500);
  assert.equal(dist.payouts[1]?.finalReward, 2500);
  assert.equal(dist.totalDistributed, 10000);
});

test('public campaign visibility only allows approved campaigns to be published and featured', () => {
  assert.equal(isApprovedForPublicVisibility('approved'), true);
  assert.equal(isApprovedForPublicVisibility('paused'), true);
  assert.equal(isApprovedForPublicVisibility('published'), true);
  assert.equal(isApprovedForPublicVisibility('pending_approval'), false);
  assert.equal(isApprovedForPublicVisibility('draft'), false);
  assert.equal(isApprovedForPublicVisibility('rejected'), false);
  assert.equal(isApprovedForPublicVisibility('archived'), false);

  const pending = evaluatePublicCampaignVisibility({ status: 'pending_approval', featured: false });
  assert.equal(pending.isPublic, false);
  assert.equal(pending.canPublishPublicly, false);
  assert.equal(pending.canFeature, false);
  assert.equal(pending.visibilityLabel, 'Hidden from public');
  assert.ok(pending.blockedReason);

  const paused = evaluatePublicCampaignVisibility({ status: 'paused', featured: false });
  assert.equal(paused.isPublic, false);
  assert.equal(paused.canPublishPublicly, true);
  assert.equal(paused.canUnpublishPublicly, false);
  assert.equal(paused.canFeature, false);

  const payBlocked = evaluatePublicCampaignVisibility({
    status: 'approved',
    paymentTypeNeedsReview: true,
  });
  assert.equal(payBlocked.canPublishPublicly, false);
  assert.ok(payBlocked.blockedReason?.includes('payment type'));

  const live = evaluatePublicCampaignVisibility({ status: 'published', featured: true });
  assert.equal(live.isPublic, true);
  assert.equal(live.canUnpublishPublicly, true);
  assert.equal(live.canPublishPublicly, false);
  assert.equal(live.canFeature, true);
  assert.equal(live.visibilityLabel, 'Visible to public');
});

test('resolvePublicCampaignPath and resolveProductionBaseUrl sanitize paths and reject placeholders', () => {
  assert.equal(resolvePublicCampaignPath('summer-launch'), '/campaigns/summer-launch');
  assert.equal(resolvePublicCampaignPath('my campaign'), '/campaigns/my%20campaign');
  assert.equal(
    resolveProductionBaseUrl('https://tesract.in/', 'http://localhost:3000'),
    'https://tesract.in',
  );
  assert.equal(
    resolveProductionBaseUrl('MY_APP_URL', 'https://ais-pre.example.run.app/foo'),
    'https://ais-pre.example.run.app',
  );
  assert.equal(resolveProductionBaseUrl('javascript:alert(1)', ''), '');
});

test('resolveRequiredVerificationDays enforces minimum 7 and maximum 30', () => {
  assert.equal(resolveRequiredVerificationDays(undefined), 7);
  assert.equal(resolveRequiredVerificationDays(null), 7);
  assert.equal(resolveRequiredVerificationDays(1), 7);
  assert.equal(resolveRequiredVerificationDays(5), 7);
  assert.equal(resolveRequiredVerificationDays(7), 7);
  assert.equal(resolveRequiredVerificationDays(14), 14);
  assert.equal(resolveRequiredVerificationDays(45), 30);
});

test('getFinalizeEligibility enforces distinct snapshots, elapsed days, status, and custom window', () => {
  const submitted = '2026-12-01T10:00:00.000Z';
  const day6 = '2026-12-07T10:00:00.000Z';
  const day7 = '2026-12-08T10:00:00.000Z';
  const day10 = '2026-12-11T10:00:00.000Z';

  // 6 checkpoints fails
  const six = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 7,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3, 4, 5, 6],
    now: day7,
  });
  assert.equal(six.eligible, false);
  assert.deepEqual(six.missingDays, [7]);

  // 7 distinct checkpoints after 7 days passes
  const seven = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 7,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
    now: day7,
  });
  assert.equal(seven.eligible, true);
  assert.equal(seven.recordedDayCount, 7);
  assert.equal(seven.missingDays.length, 0);

  // Duplicate days fail even when length is 7
  const dup = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 7,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3, 4, 4, 6, 7],
    now: day7,
  });
  assert.equal(dup.eligible, false);
  assert.deepEqual(dup.duplicateDays, [4]);
  assert.deepEqual(dup.missingDays, [5]);

  // 7 checkpoints before 7 days elapsed fails
  const tooEarly = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 7,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
    now: day6,
  });
  assert.equal(tooEarly.eligible, false);
  assert.ok(tooEarly.reason?.includes('elapsed'));

  // Setting below 7 still requires 7
  const belowMin = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 3,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3],
    now: day7,
  });
  assert.equal(belowMin.eligible, false);
  assert.equal(belowMin.requiredDays, 7);
  assert.deepEqual(belowMin.missingDays, [4, 5, 6, 7]);

  // Campaign with 10-day window requires 10 checkpoints and 10 elapsed days
  const customShort = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 10,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
    now: day10,
  });
  assert.equal(customShort.eligible, false);
  assert.equal(customShort.requiredDays, 10);
  assert.deepEqual(customShort.missingDays, [8, 9, 10]);

  const customFull = getFinalizeEligibility({
    status: 'in_verification',
    campaignWindowDays: 10,
    submittedAt: submitted,
    snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    now: day10,
  });
  assert.equal(customFull.eligible, true);
  assert.equal(customFull.recordedDayCount, 10);

  // Blocked statuses and payment type review
  assert.equal(
    getFinalizeEligibility({
      status: 'flagged',
      submittedAt: submitted,
      snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
      now: day7,
    }).eligible,
    false,
  );
  assert.equal(
    getFinalizeEligibility({
      status: 'rejected',
      submittedAt: submitted,
      snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
      now: day7,
    }).eligible,
    false,
  );
  assert.equal(
    getFinalizeEligibility({
      status: 'verified',
      submittedAt: submitted,
      snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
      now: day7,
    }).eligible,
    false,
  );
  assert.equal(
    getFinalizeEligibility({
      status: 'paid',
      submittedAt: submitted,
      snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
      now: day7,
    }).eligible,
    false,
  );
  assert.equal(
    getFinalizeEligibility({
      status: 'in_verification',
      paymentTypeNeedsReview: true,
      submittedAt: submitted,
      snapshotDayNumbers: [1, 2, 3, 4, 5, 6, 7],
      now: day7,
    }).eligible,
    false,
  );
});

test('canRecordSnapshotDay rejects duplicates, out-of-range days, early days, unannotated late entries, and closed submissions', () => {
  const submitted = '2026-12-01T10:00:00.000Z';
  const beforeDay2 = '2026-12-03T09:59:59.000Z'; // 47h59m59s elapsed
  const exactDay2 = '2026-12-03T10:00:00.000Z'; // 48h elapsed
  const exactDuePlus24h = '2026-12-04T10:00:00.000Z'; // 72h elapsed (boundary: not late)
  const lateDay2 = '2026-12-04T10:00:01.000Z'; // 72h00m01s elapsed (late!)
  const day10 = '2026-12-11T10:00:00.000Z';

  // Early Day 2 rejected until 2 full 24h periods pass
  const early = canRecordSnapshotDay({
    status: 'in_verification',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1],
    submittedAt: submitted,
    now: beforeDay2,
  });
  assert.equal(early.allowed, false);
  assert.equal(early.isLate, false);

  // Exactly 48h elapsed -> allowed and not late
  const onTime = canRecordSnapshotDay({
    status: 'in_verification',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1, 4],
    submittedAt: submitted,
    now: exactDay2,
  });
  assert.equal(onTime.allowed, true);
  assert.equal(onTime.isLate, false);

  // Exactly 24h after due -> still not late
  const boundary = canRecordSnapshotDay({
    status: 'in_verification',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1],
    submittedAt: submitted,
    now: exactDuePlus24h,
  });
  assert.equal(boundary.allowed, true);
  assert.equal(boundary.isLate, false);

  // Late (>24h past due) without verifier note -> rejected
  const lateNoNote = canRecordSnapshotDay({
    status: 'in_verification',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1],
    submittedAt: submitted,
    now: lateDay2,
    verifierNote: '  ',
  });
  assert.equal(lateNoNote.allowed, false);
  assert.equal(lateNoNote.isLate, true);

  // Late with verifier note -> allowed and marked late
  const lateWithNote = canRecordSnapshotDay({
    status: 'flagged',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1, 4],
    submittedAt: submitted,
    now: lateDay2,
    verifierNote: 'Observed late on Dec 4 during manual audit.',
  });
  assert.equal(lateWithNote.allowed, true);
  assert.equal(lateWithNote.isLate, true);

  // Pure timestamp helper agrees
  assert.equal(isSnapshotLate(submitted, 2, exactDuePlus24h), false);
  assert.equal(isSnapshotLate(submitted, 2, lateDay2), true);

  // Duplicate day rejected
  assert.equal(
    canRecordSnapshotDay({
      status: 'in_verification',
      dayNumber: 4,
      campaignWindowDays: 7,
      existingDayNumbers: [1, 4],
      submittedAt: submitted,
      now: day10,
      verifierNote: 'late note',
    }).allowed,
    false,
  );
  // Out-of-range days rejected/allowed per campaign window (max 30)
  assert.equal(
    canRecordSnapshotDay({
      status: 'in_verification',
      dayNumber: 8,
      campaignWindowDays: 7,
      existingDayNumbers: [1],
      submittedAt: submitted,
      now: day10,
    }).allowed,
    false,
  );
  // Day 8 on a 10-day window is late on day 10 (>24h past Dec 9 due time), so verifierNote is required
  assert.equal(
    canRecordSnapshotDay({
      status: 'in_verification',
      dayNumber: 8,
      campaignWindowDays: 10,
      existingDayNumbers: [1],
      submittedAt: submitted,
      now: day10,
    }).allowed,
    false,
  );
  assert.equal(
    canRecordSnapshotDay({
      status: 'in_verification',
      dayNumber: 8,
      campaignWindowDays: 10,
      existingDayNumbers: [1],
      submittedAt: submitted,
      now: day10,
      verifierNote: 'Late observation on day 10 for a 10-day campaign.',
    }).allowed,
    true,
  );
  assert.equal(
    canRecordSnapshotDay({
      status: 'in_verification',
      dayNumber: 31,
      campaignWindowDays: 45,
      existingDayNumbers: [],
      submittedAt: '2026-10-01T10:00:00.000Z',
      now: day10,
      verifierNote: 'late',
    }).allowed,
    false,
  );
  // Closed submissions rejected
  assert.equal(
    canRecordSnapshotDay({
      status: 'verified',
      dayNumber: 5,
      campaignWindowDays: 7,
      existingDayNumbers: [],
      submittedAt: submitted,
      now: day10,
    }).allowed,
    false,
  );
  assert.equal(
    canRecordSnapshotDay({
      status: 'rejected',
      dayNumber: 5,
      campaignWindowDays: 7,
      existingDayNumbers: [],
      submittedAt: submitted,
      now: day10,
    }).allowed,
    false,
  );
});

test('canPublishCampaign checks every status, paymentTypeNeedsReview, and distributed pools without altering isApprovedForPublicVisibility', () => {
  // Draft, pending, rejected, archived, already published -> blocked
  for (const s of ['draft', 'pending_approval', 'rejected', 'archived', 'published']) {
    assert.equal(canPublishCampaign({ status: s }).allowed, false, `Expected ${s} to be blocked`);
  }
  // Approved, paused, completed -> allowed when review flag is false and pool not distributed
  for (const s of ['approved', 'paused', 'completed']) {
    assert.equal(canPublishCampaign({ status: s }).allowed, true, `Expected ${s} to be allowed`);
  }
  // Blocked when payment type needs review
  assert.equal(
    canPublishCampaign({ status: 'approved', paymentTypeNeedsReview: true }).allowed,
    false,
  );
  assert.equal(
    canPublishCampaign({ status: 'paused', paymentTypeNeedsReview: true }).allowed,
    false,
  );
  // Blocked when pool is distributed (even for completed/paused/approved)
  assert.equal(
    canPublishCampaign({
      status: 'completed',
      campaignType: 'pool',
      poolDistributionStatus: 'distributed',
    }).allowed,
    false,
  );
  // Decision 3: isApprovedForPublicVisibility remains untouched for public display checks
  assert.equal(isApprovedForPublicVisibility('completed'), true);
});

test('withdrawal transitions enforce allowed source statuses and warning for processing reject', () => {
  // pending -> approve, reject only
  assert.deepEqual(getAllowedWithdrawalActions('pending').sort(), ['approve', 'reject']);
  assert.equal(canTransitionWithdrawal('pending', 'approve').nextStatus, 'approved');
  assert.equal(canTransitionWithdrawal('pending', 'reject').nextStatus, 'rejected');
  assert.equal(canTransitionWithdrawal('pending', 'processing').allowed, false);
  assert.equal(canTransitionWithdrawal('pending', 'confirm_paid').allowed, false);

  // approved -> processing, confirm_paid, reject
  assert.deepEqual(getAllowedWithdrawalActions('approved').sort(), ['confirm_paid', 'processing', 'reject']);
  assert.equal(canTransitionWithdrawal('approved', 'processing').nextStatus, 'processing');
  assert.equal(canTransitionWithdrawal('approved', 'confirm_paid').requiresUtr, true);
  assert.equal(canTransitionWithdrawal('approved', 'reject').warnMoneySentCheck, false);

  // processing -> confirm_paid, reject (with money-sent warning)
  assert.deepEqual(getAllowedWithdrawalActions('processing').sort(), ['confirm_paid', 'reject']);
  assert.equal(canTransitionWithdrawal('processing', 'confirm_paid').nextStatus, 'paid');
  const procReject = canTransitionWithdrawal('processing', 'reject');
  assert.equal(procReject.allowed, true);
  assert.equal(procReject.warnMoneySentCheck, true);

  // closed statuses allow nothing
  for (const closed of ['paid', 'rejected']) {
    assert.deepEqual(getAllowedWithdrawalActions(closed), []);
    for (const act of ['approve', 'processing', 'confirm_paid', 'reject'] as const) {
      assert.equal(canTransitionWithdrawal(closed, act).allowed, false);
    }
  }
});

test('evaluatePoolDistributionReadiness blocks when any submission is pending, in verification, or flagged', () => {
  const blockedPending = evaluatePoolDistributionReadiness({
    campaignType: 'pool',
    paymentTypeNeedsReview: false,
    poolAllocationMethod: 'proportional',
    poolDistributionStatus: 'open',
    submissionStatuses: ['verified', 'submitted'],
  });
  assert.equal(blockedPending.allowed, false);
  assert.equal(blockedPending.pendingCount, 1);
  assert.equal(blockedPending.verifiedCount, 1);

  const blockedFlagged = evaluatePoolDistributionReadiness({
    campaignType: 'pool',
    paymentTypeNeedsReview: false,
    poolAllocationMethod: 'rank_based',
    poolDistributionStatus: 'open',
    submissionStatuses: ['verified', 'in_verification', 'flagged'],
  });
  assert.equal(blockedFlagged.allowed, false);
  assert.equal(blockedFlagged.pendingCount, 2);

  const ready = evaluatePoolDistributionReadiness({
    campaignType: 'pool',
    paymentTypeNeedsReview: false,
    poolAllocationMethod: 'proportional',
    poolDistributionStatus: 'open',
    submissionStatuses: ['verified', 'rejected'],
  });
  assert.equal(ready.allowed, true);
  assert.equal(ready.pendingCount, 0);
  assert.equal(ready.verifiedCount, 1);

  const viewPay = evaluatePoolDistributionReadiness({
    campaignType: 'view_pay',
    submissionStatuses: ['verified'],
  });
  assert.equal(viewPay.allowed, false);

  const alreadyDist = evaluatePoolDistributionReadiness({
    campaignType: 'pool',
    poolAllocationMethod: 'proportional',
    poolDistributionStatus: 'distributed',
    submissionStatuses: ['verified'],
  });
  assert.equal(alreadyDist.allowed, false);
});

test('canonicalizeVideoUrl collapses platform variants and tracking params while keeping distinct videos separate', () => {
  // YouTube variants match
  const yt1 = canonicalizeVideoUrl('https://youtu.be/abc123XYZ?si=track1');
  const yt2 = canonicalizeVideoUrl('https://www.youtube.com/watch?v=abc123XYZ&utm_source=ig&t=12s');
  const yt3 = canonicalizeVideoUrl('https://m.youtube.com/shorts/abc123XYZ/');
  assert.equal(yt1, 'https://www.youtube.com/watch?v=abc123XYZ');
  assert.equal(yt2, yt1);
  assert.equal(yt3, yt1);

  // Distinct YouTube video stays distinct
  const ytOther = canonicalizeVideoUrl('https://youtu.be/DIFFERENT99');
  assert.notEqual(ytOther, yt1);

  // Instagram variants match
  const ig1 = canonicalizeVideoUrl('https://www.instagram.com/reel/Cxyz123/?igsh=abc');
  const ig2 = canonicalizeVideoUrl('https://instagram.com/reels/Cxyz123');
  assert.equal(ig1, 'https://www.instagram.com/reel/Cxyz123');
  assert.equal(ig2, ig1);
  assert.notEqual(canonicalizeVideoUrl('https://www.instagram.com/reel/OTHER999/'), ig1);

  // TikTok
  const tt1 = canonicalizeVideoUrl('https://www.tiktok.com/@CreatorOne/video/7123456789?is_from_webapp=1');
  const tt2 = canonicalizeVideoUrl('https://tiktok.com/@creatorone/video/7123456789/');
  assert.equal(tt1, 'https://www.tiktok.com/@creatorone/video/7123456789');
  assert.equal(tt2, tt1);

  // X / Twitter
  const x1 = canonicalizeVideoUrl('https://twitter.com/TesractIN/status/1800123456789?s=20');
  const x2 = canonicalizeVideoUrl('https://x.com/tesractin/status/1800123456789/');
  assert.equal(x1, 'https://x.com/tesractin/status/1800123456789');
  assert.equal(x2, x1);

  // Invalid / unsafe URLs rejected
  assert.equal(canonicalizeVideoUrl('javascript:alert(1)'), null);
  assert.equal(canonicalizeVideoUrl('not-a-url'), null);
});

test('isDemoSeedEnabled is strictly off unless ENABLE_DEMO_SEED equals true', () => {
  assert.equal(isDemoSeedEnabled(undefined), false);
  assert.equal(isDemoSeedEnabled(''), false);
  assert.equal(isDemoSeedEnabled('false'), false);
  assert.equal(isDemoSeedEnabled('1'), false);
  assert.equal(isDemoSeedEnabled('yes'), false);
  assert.equal(isDemoSeedEnabled('TRUE'), false);
  assert.equal(isDemoSeedEnabled('true'), true);
  assert.equal(isDemoSeedEnabled(' true '), true);
});

test('canRecordSnapshotDay rejects checkpoints recorded less than 12 hours after the previous one', () => {
  const submitted = '2026-12-01T00:00:00.000Z';
  const lastRecorded = '2026-12-05T10:00:00.000Z';

  // 11h59m59s later -> rejected (even with verifierNote for late entry)
  const tooSoon = canRecordSnapshotDay({
    status: 'in_verification',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1, 4],
    submittedAt: submitted,
    lastRecordedAt: lastRecorded,
    now: '2026-12-05T21:59:59.000Z',
    verifierNote: 'Late observation on Dec 5.',
  });
  assert.equal(tooSoon.allowed, false);
  assert.equal(tooSoon.isLate, true);
  assert.equal(tooSoon.nextAllowedAtIso, '2026-12-05T22:00:00.000Z');
  assert.match(String(tooSoon.reason), /12 hours apart/);

  // Exactly 12h00m00s later -> allowed
  const exact12h = canRecordSnapshotDay({
    status: 'in_verification',
    dayNumber: 2,
    campaignWindowDays: 7,
    existingDayNumbers: [1, 4],
    submittedAt: submitted,
    lastRecordedAt: lastRecorded,
    now: '2026-12-05T22:00:00.000Z',
    verifierNote: 'Late observation on Dec 5 at 22:00Z.',
  });
  assert.equal(exact12h.allowed, true);
  assert.equal(exact12h.isLate, true);
  assert.equal(exact12h.nextAllowedAtIso, null);

  // First checkpoint (no lastRecordedAt) is not blocked by spacing
  const firstSnap = canRecordSnapshotDay({
    status: 'submitted',
    dayNumber: 1,
    campaignWindowDays: 7,
    existingDayNumbers: [],
    submittedAt: submitted,
    lastRecordedAt: null,
    now: '2026-12-02T00:00:00.000Z',
  });
  assert.equal(firstSnap.allowed, true);
});

test('fraud metrics compare checkpoints in recordedAt order so late earlier-day entries never produce zero intervals or false drops', () => {
  // Day 1 recorded Dec 2 (10,000), Day 4 recorded Dec 5 (30,000),
  // Day 2 recorded LATE on Dec 6 (45,000, flagged!)
  const snaps = [
    { id: 1, dayNumber: 1, recordedViews: 10000, recordedAt: '2026-12-02T10:00:00.000Z' },
    { id: 2, dayNumber: 2, recordedViews: 45000, recordedAt: '2026-12-06T10:00:00.000Z', suspiciousFlag: true, verifierNote: 'Observed late on Dec 6' },
    { id: 3, dayNumber: 4, recordedViews: 30000, recordedAt: '2026-12-05T10:00:00.000Z' },
  ];

  const metrics = computeChronologicalSnapshotMetrics(snaps);
  // Recorded order must be Day 1 -> Day 4 -> Day 2
  assert.deepEqual(
    metrics.map((m) => m.snapshot.dayNumber),
    [1, 4, 2],
  );
  // Day 4 compares to Day 1 (72h, +20,000, +200%)
  assert.equal(metrics[1].previousRecordedDay, 1);
  assert.equal(metrics[1].deltaSincePrevRecorded, 20000);
  assert.equal(metrics[1].intervalHoursSincePrevRecorded, 72);
  assert.equal(metrics[1].growthRatePercent, 200);
  // Late Day 2 compares to Day 4 (24h, +15,000, +50%) — NOT a false drop vs Day 4 or wrong comparison to Day 1
  assert.equal(metrics[2].previousRecordedDay, 4);
  assert.equal(metrics[2].previousRecordedViews, 30000);
  assert.equal(metrics[2].deltaSincePrevRecorded, 15000);
  assert.equal(metrics[2].intervalHoursSincePrevRecorded, 24);
  assert.equal(metrics[2].growthRatePercent, 50);

  const summary = computeFraudAnomalySummary(snaps, '');
  assert.equal(summary.flagSource, 'snapshot_flag');
  assert.equal(summary.dayNumber, 2);
  assert.equal(summary.previousDayNumber, 4);
  assert.equal(summary.previousViews, 30000);
  assert.equal(summary.newViews, 45000);
  assert.equal(summary.viewIncrease, 15000);
  assert.equal(summary.growthRatePercent, 50);
  assert.equal(summary.intervalHours, 24);
});

test('isAllowedCampaignAssetUpload requires both matching extension and MIME and rejects application/octet-stream', () => {
  // Common video formats Brands upload
  const allowedVideoCases: Array<[string, string]> = [
    ['clip.mp4', 'video/mp4'],
    ['RAW_FOOTAGE.MOV', 'video/quicktime'],
    ['iphone.m4v', 'video/x-m4v'],
    ['iphone_alt.m4v', 'video/mp4'],
    ['cut.webm', 'video/webm'],
    ['stream.mkv', 'video/x-matroska'],
    ['archive_cam.avi', 'video/x-msvideo'],
    ['broadcast.mpeg', 'video/mpeg'],
    ['promo.mpg', 'video/mpeg'],
    ['open.ogv', 'video/ogg'],
  ];
  for (const [name, mime] of allowedVideoCases) {
    const res = isAllowedCampaignAssetUpload(name, mime);
    assert.equal(res.allowed, true, `Expected ${name} (${mime}) to be allowed`);
  }

  // Non-video allowed assets + MIME charset normalization
  assert.equal(isAllowedCampaignAssetUpload('pack.zip', 'application/zip').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('pack.zip', 'application/x-zip-compressed').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('brief.pdf', 'application/pdf').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('thumb.webp', 'image/webp').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('notes.txt', 'text/plain; charset=utf-8').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('captions.srt', 'application/x-subrip').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('track.mp3', 'audio/mpeg').allowed, true);
  assert.equal(isAllowedCampaignAssetUpload('stem.wav', 'audio/x-wav').allowed, true);

  // Reject application/octet-stream even with allowed extension
  assert.equal(isAllowedCampaignAssetUpload('clip.mp4', 'application/octet-stream').allowed, false);
  assert.equal(isAllowedCampaignAssetUpload('pack.zip', 'application/octet-stream').allowed, false);
  assert.equal(isAllowedCampaignAssetUpload('raw.mov', '').allowed, false);

  // Reject mismatched extension & MIME
  assert.equal(isAllowedCampaignAssetUpload('fake.png', 'video/mp4').allowed, false);
  assert.equal(isAllowedCampaignAssetUpload('fake.mp4', 'image/png').allowed, false);
  assert.equal(isAllowedCampaignAssetUpload('script.txt', 'application/pdf').allowed, false);

  // Reject disallowed extension even with allowed MIME
  assert.equal(isAllowedCampaignAssetUpload('malware.exe', 'video/mp4').allowed, false);
  assert.equal(isAllowedCampaignAssetUpload('noext', 'video/mp4').allowed, false);
});

test('canModifyCampaignAssets blocks Brands on completed/archived campaigns while allowing Admin', () => {
  assert.equal(canModifyCampaignAssets('brand', 'draft').allowed, true);
  assert.equal(canModifyCampaignAssets('brand', 'published').allowed, true);
  assert.equal(canModifyCampaignAssets('brand', 'paused').allowed, true);
  assert.equal(canModifyCampaignAssets('brand', 'completed').allowed, false);
  assert.equal(canModifyCampaignAssets('brand', 'archived').allowed, false);

  assert.equal(canModifyCampaignAssets('admin', 'completed').allowed, true);
  assert.equal(canModifyCampaignAssets('admin', 'archived').allowed, true);
});

test('findDuplicateSubmissionByCanonicalUrl catches platform variants against uncanonicalized existing rows', () => {
  const existing = [
    { id: 10, videoUrl: 'https://youtu.be/abc123XYZ?si=oldshare' },
    { id: 11, videoUrl: 'https://www.instagram.com/reels/Cxyz999/?igsh=tracking' },
    { id: 12, videoUrl: 'https://twitter.com/CreatorOne/status/1800123456789?s=20' },
  ];

  assert.equal(
    findDuplicateSubmissionByCanonicalUrl('https://www.youtube.com/watch?v=abc123XYZ', existing)?.id,
    10,
  );
  assert.equal(
    findDuplicateSubmissionByCanonicalUrl('https://www.instagram.com/reel/Cxyz999', existing)?.id,
    11,
  );
  assert.equal(
    findDuplicateSubmissionByCanonicalUrl('https://x.com/creatorone/status/1800123456789', existing)?.id,
    12,
  );
  assert.equal(
    findDuplicateSubmissionByCanonicalUrl('https://www.youtube.com/watch?v=DIFFERENT1', existing),
    null,
  );
});




