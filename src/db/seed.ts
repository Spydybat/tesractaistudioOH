import { count, eq } from 'drizzle-orm';
import { isDemoSeedEnabled } from '../lib/domain.ts';
import { db } from './index.ts';
import {
  auditLogs,
  campaignApplications,
  campaignAssets,
  campaigns,
  faqs,
  notifications,
  paymentRecords,
  platformSettings,
  socialAccounts,
  submissions,
  supportTickets,
  ticketMessages,
  users,
  verificationSnapshots,
  walletTransactions,
  withdrawalRequests,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;
let seededChecked = false;

export async function ensureSeeded(): Promise<void> {
  if (seededChecked) return;
  if (seedPromise) return seedPromise;

  seedPromise = runSeedIfEmpty()
    .then(() => {
      seededChecked = true;
    })
    .catch((err) => {
      console.error('Seed check error:', err);
    })
    .finally(() => {
      seedPromise = null;
    });

  return seedPromise;
}

async function runSeedIfEmpty(): Promise<void> {
  // === REQUIRED BOOTSTRAP (always runs on an empty database) ===
  const existingSettings = await db.select({ total: count() }).from(platformSettings);
  if ((existingSettings[0]?.total ?? 0) === 0) {
    await db
      .insert(platformSettings)
      .values({
        key: 'default',
        usdToInrRate: 84,
        verificationWindowDays: 7,
        minWithdrawalInr: '500.00',
        minWithdrawalUsd: '10.00',
        allowBrandRegistration: true,
        allowClipperRegistration: true,
        platformAnnouncement:
          'All view counts undergo a mandatory 7-day manual verification audit before wallet credit.',
        supportEmail: 'ops@tesract.in',
      })
      .onConflictDoNothing();
  }

  const existingFaqs = await db.select({ total: count() }).from(faqs);
  if ((existingFaqs[0]?.total ?? 0) === 0) {
    await db.insert(faqs).values([
      {
        groupName: 'General',
        question: 'How does TESRACT calculate clip earnings?',
        answer:
          'Earnings are calculated strictly from verified eligible views using the formula: Earnings = (Final Eligible Views / 1000) × Campaign CPM. Payouts never exceed a clip’s maximum cap or the campaign’s remaining budget.',
        sortOrder: 1,
      },
      {
        groupName: 'General',
        question: 'Why is there a seven-day verification window?',
        answer:
          'Seven days lets our operations team track organic momentum across Instagram Reels, YouTube Shorts, TikTok, and X, audit sudden view spikes, and filter out invalid or artificially inflated traffic before releasing payouts.',
        sortOrder: 2,
      },
      {
        groupName: 'Clippers',
        question: 'Do I need a minimum follower count to join campaigns?',
        answer:
          'No. TESRACT is performance-based. Anyone with an active Instagram, YouTube, TikTok, or X account can join open campaigns, download authorized footage, and earn strictly on verified views.',
        sortOrder: 3,
      },
      {
        groupName: 'Clippers',
        question: 'How do withdrawals work in INR and USD?',
        answer:
          'Verified earnings credit directly to your campaign-currency wallet (INR or USD). Once you meet the minimum withdrawal threshold, request a payout via UPI or Bank Transfer (IMPS/NEFT). Admin processes the transfer and records the UTR reference in your payment history.',
        sortOrder: 4,
      },
      {
        groupName: 'Clippers',
        question: 'Can I reuse copyrighted music or unapproved footage?',
        answer:
          'Only download and edit authorized assets attached to the campaign brief. Submissions violating brand rules, missing required disclosures, or reusing prohibited clips are rejected during moderation.',
        sortOrder: 5,
      },
      {
        groupName: 'Brands',
        question: 'How are campaigns launched and protected against overspend?',
        answer:
          'Create a campaign draft with source footage, rules, CPM rate, total budget, and per-clip cap, then submit for Admin review. Once published, our server enforces hard budget caps—no payout can ever exceed your allocated pool.',
        sortOrder: 6,
      },
      {
        groupName: 'Brands',
        question: 'Do we pay for bot or unverified views?',
        answer:
          'Never. Only Admin-finalized eligible views after the 7-day verification review count against your campaign budget. Flagged or suspicious submissions are held and excluded unless cleared.',
        sortOrder: 7,
      },
    ]);
  }

  // === DEMO DATA SEEDING (disabled by default; requires ENABLE_DEMO_SEED=true) ===
  if (!isDemoSeedEnabled(process.env['ENABLE_DEMO_SEED'])) {
    return;
  }

  const existingCampaigns = await db.select({ total: count() }).from(campaigns);
  if ((existingCampaigns[0]?.total ?? 0) > 0) {
    return;
  }

  // Insert reference seeded Brand and Clipper records (non-authenticating UIDs)
  const [brandOne] = await db
    .insert(users)
    .values({
      uid: 'seed_brand_founderlens',
      email: 'partnerships@founderlens.in',
      displayName: 'Aarav Mehta',
      role: 'brand',
      onboardingComplete: true,
      city: 'Mumbai',
      companyName: 'FounderLens Media',
      companyWebsite: 'https://founderlens.in',
      companyCategory: 'Podcast',
      preferredCurrency: 'INR',
      bio: 'Business & startup podcast network producing weekly founder interviews across India.',
      isSeeded: true,
    })
    .onConflictDoNothing()
    .returning();

  const [brandTwo] = await db
    .insert(users)
    .values({
      uid: 'seed_brand_kineticaudio',
      email: 'growth@kineticaudio.co',
      displayName: 'Priya Nair',
      role: 'brand',
      onboardingComplete: true,
      city: 'Bengaluru',
      companyName: 'Kinetic Audio Labs',
      companyWebsite: 'https://kineticaudio.co',
      companyCategory: 'D2C',
      preferredCurrency: 'INR',
      bio: 'Direct-to-consumer studio acoustic gear and wireless earbuds engineered in Bengaluru.',
      isSeeded: true,
    })
    .onConflictDoNothing()
    .returning();

  const [brandThree] = await db
    .insert(users)
    .values({
      uid: 'seed_brand_veloce',
      email: 'creators@velocegg.com',
      displayName: 'Rohan Kapoor',
      role: 'brand',
      onboardingComplete: true,
      city: 'Hyderabad',
      companyName: 'Veloce Esports',
      companyWebsite: 'https://velocegg.com',
      companyCategory: 'Gaming',
      preferredCurrency: 'USD',
      bio: 'Competitive South Asian esports roster and tournament broadcast house.',
      isSeeded: true,
    })
    .onConflictDoNothing()
    .returning();

  const [clipperOne] = await db
    .insert(users)
    .values({
      uid: 'seed_clipper_kabir',
      email: 'kabir.edits@example.com',
      displayName: 'Kabir Sharma',
      role: 'clipper',
      onboardingComplete: true,
      city: 'Pune',
      bio: 'Short-form retention editor specializing in founder podcasts and kinetic captions.',
      preferredCurrency: 'INR',
      payoutMethod: 'upi',
      upiId: 'kabir.edits@okaxis',
      isSeeded: true,
    })
    .onConflictDoNothing()
    .returning();

  const [clipperTwo] = await db
    .insert(users)
    .values({
      uid: 'seed_clipper_ananya',
      email: 'ananya.cuts@example.com',
      displayName: 'Ananya Verma',
      role: 'clipper',
      onboardingComplete: true,
      city: 'Delhi',
      bio: 'High-pacing Reels & Shorts editor covering esports tournaments and music sessions.',
      preferredCurrency: 'USD',
      payoutMethod: 'bank_transfer',
      bankAccountName: 'Ananya Verma',
      bankAccountNumber: 'XXXX-XXXX-4821',
      bankIfsc: 'HDFC0001420',
      bankName: 'HDFC Bank',
      isSeeded: true,
    })
    .onConflictDoNothing()
    .returning();

  const resolvedBrandOne =
    brandOne ??
    (await db.select().from(users).where(eq(users.uid, 'seed_brand_founderlens')).limit(1))[0];
  const resolvedBrandTwo =
    brandTwo ??
    (await db.select().from(users).where(eq(users.uid, 'seed_brand_kineticaudio')).limit(1))[0];
  const resolvedBrandThree =
    brandThree ??
    (await db.select().from(users).where(eq(users.uid, 'seed_brand_veloce')).limit(1))[0];
  const resolvedClipperOne =
    clipperOne ??
    (await db.select().from(users).where(eq(users.uid, 'seed_clipper_kabir')).limit(1))[0];
  const resolvedClipperTwo =
    clipperTwo ??
    (await db.select().from(users).where(eq(users.uid, 'seed_clipper_ananya')).limit(1))[0];

  if (!resolvedBrandOne || !resolvedBrandTwo || !resolvedBrandThree || !resolvedClipperOne || !resolvedClipperTwo) {
    return;
  }

  // Social accounts for seeded clippers
  const [kabirIg] = await db
    .insert(socialAccounts)
    .values([
      {
        userId: resolvedClipperOne.id,
        platform: 'instagram',
        handle: '@kabirclips.in',
        profileUrl: 'https://instagram.com/kabirclips.in',
        followersCount: 18400,
        verified: true,
      },
      {
        userId: resolvedClipperOne.id,
        platform: 'youtube',
        handle: '@KabirShortsHQ',
        profileUrl: 'https://youtube.com/@KabirShortsHQ',
        followersCount: 9200,
        verified: true,
      },
      {
        userId: resolvedClipperTwo.id,
        platform: 'youtube',
        handle: '@AnanyaCuts',
        profileUrl: 'https://youtube.com/@AnanyaCuts',
        followersCount: 24100,
        verified: true,
      },
    ])
    .returning();

  // Seed 6 realistic campaigns across statuses & currencies
  const insertedCampaigns = await db
    .insert(campaigns)
    .values([
      {
        slug: 'founderlens-season-4-podcast-clips',
        brandId: resolvedBrandOne.id,
        title: 'FounderLens Season 4 — Sharpest Startup Moments',
        brandDisplayName: 'FounderLens Media',
        category: 'Podcast',
        summary: 'Clip 30–60s high-retention insights from our 2-hour Mumbai founder interviews.',
        description:
          'We are releasing 12 long-form episodes with Indian fintech, SaaS, and D2C founders. Pull contrarian insights, unit-economics breakdowns, and candid hiring stories formatted in clean 9:16 vertical cuts with high-legibility subtitles.',
        rules:
          '1. Duration between 28 and 65 seconds.\n2. Open with a sharp verbal hook inside the first 2 seconds.\n3. Credit @founderlens.in cleanly in caption or subtle lower-third.\n4. Use clean sans-serif captions with zero watermarks.\n5. Submit live video URL within 24 hours of publishing.',
        prohibitedRules:
          'No misleading clickbait overlays, no re-uploads from other clippers, no political commentary edits, no artificial engagement boosts.',
        allowedPlatforms: ['instagram', 'youtube'],
        campaignType: 'view_pay',
        viewRateUnit: 1000,
        currency: 'INR',
        cpmRate: '180.00',
        totalBudget: '250000.00',
        spentAmount: '34200.00',
        minViewsThreshold: 2000,
        maxPayoutPerClip: '18000.00',
        verificationWindowDays: 7,
        startDate: '2026-12-01',
        endDate: '2027-01-31',
        status: 'published',
        coverImageKey: 'podcast',
        featured: true,
      },
      {
        slug: 'veloce-winter-invitational-highlights',
        brandId: resolvedBrandThree.id,
        title: 'Veloce Winter Invitational — Clutch & Comms Cuts',
        brandDisplayName: 'Veloce Esports',
        category: 'Gaming',
        summary: 'High-energy tournament plays, desk reactions, and raw team comms in vertical format.',
        description:
          'Clip broadcast highlights from our Hyderabad LAN Invitational. We reward editors who pair sharp game-sense framing with readable minimap crops and live comms captions.',
        rules:
          '1. Vertical 9:16 aspect ratio at 1080×1920, 60fps preferred.\n2. Keep team comms audio crisp beneath game SFX.\n3. Tag @velocegg on Instagram/X or #VeloceInvitational in title.\n4. Minimum clip duration 18 seconds.',
        prohibitedRules:
          'Do not overlay betting links, competitor team logos, or copyrighted soundtrack replacements.',
        allowedPlatforms: ['youtube', 'instagram', 'tiktok', 'x'],
        campaignType: 'pool',
        viewRateUnit: 1000,
        currency: 'USD',
        cpmRate: '0.00',
        poolAllocationMethod: 'proportional',
        poolIndividualCap: '500.00',
        poolMinViewsPerClipper: 5000,
        totalBudget: '4000.00',
        spentAmount: '648.00',
        minViewsThreshold: 5000,
        maxPayoutPerClip: '300.00',
        verificationWindowDays: 7,
        startDate: '2026-12-05',
        endDate: '2027-01-20',
        status: 'published',
        coverImageKey: 'gaming',
        featured: true,
      },
      {
        slug: 'kinetic-audio-pulse-launch',
        brandId: resolvedBrandTwo.id,
        title: 'Kinetic Pulse Studio Earbuds — Launch Storytelling',
        brandDisplayName: 'Kinetic Audio Labs',
        category: 'D2C',
        summary: 'Craft sleek product teardown and acoustic demo clips from our Bengaluru studio reel.',
        description:
          'Help introduce the Pulse Studio wireless earbuds to creators, commuters, and engineers across India. Use the authorized B-roll, acoustic test footage, and founder walkthrough clips provided in the vault.',
        rules:
          '1. Must include at least 4 seconds of genuine Pulse hardware footage.\n2. Maintain honest specs (42dB ANC, 38hr total playback).\n3. Include #KineticPulse in description.\n4. Keep pacing clean and editorial.',
        prohibitedRules:
          'No fake price discount claims or unverified medical/hearing claims.',
        allowedPlatforms: ['instagram', 'youtube'],
        campaignType: 'view_pay',
        viewRateUnit: 1000,
        currency: 'INR',
        cpmRate: '220.00',
        totalBudget: '180000.00',
        spentAmount: '19800.00',
        minViewsThreshold: 1500,
        maxPayoutPerClip: '15000.00',
        verificationWindowDays: 7,
        startDate: '2026-12-10',
        endDate: '2027-02-10',
        status: 'published',
        coverImageKey: 'd2c',
        featured: true,
      },
      {
        slug: 'analog-nights-indie-sessions',
        brandId: resolvedBrandOne.id,
        title: 'Analog Nights — Indie Producer Studio Sessions',
        brandDisplayName: 'FounderLens Media',
        category: 'Music',
        summary: 'Isolate raw synth builds, vocal takes, and mix breakdowns from live studio sessions.',
        description:
          'Our live analog session series features independent Indian composers breaking down hit hooks from scratch. Clip the exact moment a beat drops or a raw vocal locks into the console mix.',
        rules:
          '1. Use only the cleared master audio tracks inside the campaign folder.\n2. Show the studio performance without heavy visual distortion.\n3. Credit the featured artist in the first line of the caption.',
        prohibitedRules:
          'Do not rip unlicensed commercial audio or alter tempo beyond 10%.',
        allowedPlatforms: ['instagram', 'youtube', 'tiktok'],
        campaignType: 'pool',
        viewRateUnit: 1000,
        currency: 'INR',
        cpmRate: '0.00',
        poolAllocationMethod: 'rank_based',
        poolRewardTiers: [
          { rank: 1, label: '1st Place', amount: 50000 },
          { rank: 2, label: '2nd Place', amount: 35000 },
          { rank: 3, label: '3rd Place', amount: 20000 },
          { rank: 4, label: '4th Place', amount: 15000 },
        ],
        poolMinViewsPerClipper: 1000,
        totalBudget: '120000.00',
        spentAmount: '0.00',
        minViewsThreshold: 1000,
        maxPayoutPerClip: '12000.00',
        verificationWindowDays: 7,
        startDate: '2026-12-15',
        endDate: '2027-02-28',
        status: 'published',
        coverImageKey: 'music',
        featured: false,
      },
      {
        slug: 'founderlens-ai-engineering-roundtable',
        brandId: resolvedBrandOne.id,
        title: 'Systems at Scale — CTO Roundtable Clips',
        brandDisplayName: 'FounderLens Media',
        category: 'Tech',
        summary: 'Short technical architecture stories from Bengaluru engineering leaders.',
        description:
          'Pending final review: 6 episodes covering distributed payments, database scaling, and product velocity across Indian fintechs.',
        rules:
          '1. Keep charts and code snippets crisp on mobile screens.\n2. 35–75 seconds runtime.\n3. Tag @founderlens.in.',
        prohibitedRules: 'No out-of-context quotes about competing companies.',
        allowedPlatforms: ['youtube', 'x', 'instagram'],
        currency: 'USD',
        cpmRate: '3.00',
        totalBudget: '2500.00',
        spentAmount: '0.00',
        minViewsThreshold: 2500,
        maxPayoutPerClip: '250.00',
        verificationWindowDays: 7,
        startDate: '2026-12-22',
        endDate: '2027-02-15',
        status: 'pending_approval',
        coverImageKey: 'gaming',
        featured: false,
      },
    ])
    .returning();

  const [campPodcast, campGaming, campD2c, campMusic] = insertedCampaigns;

  // Campaign assets (authorized footage links)
  await db.insert(campaignAssets).values([
    {
      campaignId: campPodcast.id,
      assetType: 'external_link',
      label: 'Episode 41–44 Master 4K ProRes & Multi-cam Pack',
      provider: 'Google Drive',
      externalUrl: 'https://drive.google.com',
      downloadCount: 48,
    },
    {
      campaignId: campPodcast.id,
      assetType: 'external_link',
      label: 'FounderLens Lower-Thirds & Caption Font Kit',
      provider: 'Dropbox',
      externalUrl: 'https://www.dropbox.com',
      downloadCount: 39,
    },
    {
      campaignId: campGaming.id,
      assetType: 'external_link',
      label: 'LAN Finals Clean Feed + Isolated Comms Audio',
      provider: 'Frame.io',
      externalUrl: 'https://frame.io',
      downloadCount: 62,
    },
    {
      campaignId: campD2c.id,
      assetType: 'external_link',
      label: 'Kinetic Pulse Studio B-Roll & Product Teardown Vault',
      provider: 'Google Drive',
      externalUrl: 'https://drive.google.com',
      downloadCount: 27,
    },
    {
      campaignId: campMusic.id,
      assetType: 'external_link',
      label: 'Analog Nights Cleared Master Stems & Camera A/B',
      provider: 'Google Drive',
      externalUrl: 'https://drive.google.com',
      downloadCount: 14,
    },
  ]);

  // Seed applications
  await db.insert(campaignApplications).values([
    { campaignId: campPodcast.id, clipperId: resolvedClipperOne.id, status: 'joined' },
    { campaignId: campD2c.id, clipperId: resolvedClipperOne.id, status: 'joined' },
    { campaignId: campGaming.id, clipperId: resolvedClipperTwo.id, status: 'joined' },
  ]);

  // Seed submissions across lifecycle states
  const [subVerified, subInVerification, subFlagged] = await db
    .insert(submissions)
    .values([
      {
        campaignId: campPodcast.id,
        clipperId: resolvedClipperOne.id,
        socialAccountId: kabirIg?.id ?? null,
        platform: 'instagram',
        videoUrl: 'https://www.instagram.com/reel/tesract-demo-fl01',
        videoTitle: 'Why profitable D2C brands ignore blitzscaling',
        captionNotes: 'Hook opened on gross margin discipline from Episode 42.',
        publishedDate: '2026-12-08',
        currency: 'INR',
        reportedViews: 100000,
        currentTrackedViews: 100000,
        finalEligibleViews: 100000,
        calculatedEarnings: '18000.00',
        verificationDay: 7,
        status: 'paid',
        reviewNotes: 'Clean organic velocity verified across all 7 days. Capped at per-clip max ₹18,000.',
        finalizedAt: new Date('2026-12-15T10:30:00Z'),
      },
      {
        campaignId: campD2c.id,
        clipperId: resolvedClipperOne.id,
        socialAccountId: kabirIg?.id ?? null,
        platform: 'youtube',
        videoUrl: 'https://youtube.com/shorts/tesract-demo-ka02',
        videoTitle: '42dB ANC studio test on Mumbai local train',
        captionNotes: 'Side-by-side noise floor comparison using provided raw mic feed.',
        publishedDate: '2026-12-17',
        currency: 'INR',
        reportedViews: 24500,
        currentTrackedViews: 31800,
        finalEligibleViews: 0,
        calculatedEarnings: '0.00',
        verificationDay: 4,
        status: 'in_verification',
        reviewNotes: 'Steady organic retention through Day 4.',
      },
      {
        campaignId: campGaming.id,
        clipperId: resolvedClipperTwo.id,
        socialAccountId: null,
        platform: 'youtube',
        videoUrl: 'https://youtube.com/shorts/tesract-demo-vg03',
        videoTitle: '1v4 Final Round Clutch with raw comms',
        captionNotes: 'Subtitled LAN shoutcast with zoomed minimap.',
        publishedDate: '2026-12-16',
        currency: 'USD',
        reportedViews: 84000,
        currentTrackedViews: 84000,
        finalEligibleViews: 0,
        calculatedEarnings: '0.00',
        verificationDay: 5,
        status: 'flagged',
        fraudReason: 'Unusual 48K view spike within 40 minutes overnight on Day 4; pending manual audience audit.',
        reviewNotes: 'Hold payout until geography and retention check completes.',
      },
    ])
    .returning();

  // Seed 7-day verification snapshots
  await db.insert(verificationSnapshots).values([
    { submissionId: subVerified.id, dayNumber: 1, recordedViews: 14200, deltaViews: 14200, verifierNote: 'Initial organic pickup' },
    { submissionId: subVerified.id, dayNumber: 3, recordedViews: 52800, deltaViews: 38600, verifierNote: 'Healthy share-to-view ratio' },
    { submissionId: subVerified.id, dayNumber: 5, recordedViews: 83400, deltaViews: 30600, verifierNote: 'Consistent curve' },
    { submissionId: subVerified.id, dayNumber: 7, recordedViews: 100000, deltaViews: 16600, verifierNote: 'Final Day 7 audit passed' },
    { submissionId: subInVerification.id, dayNumber: 1, recordedViews: 6200, deltaViews: 6200, verifierNote: 'Verified live link & rules' },
    { submissionId: subInVerification.id, dayNumber: 2, recordedViews: 15400, deltaViews: 9200, verifierNote: 'Normal growth' },
    { submissionId: subInVerification.id, dayNumber: 4, recordedViews: 31800, deltaViews: 16400, verifierNote: 'Strong comment engagement' },
    { submissionId: subFlagged.id, dayNumber: 1, recordedViews: 8400, deltaViews: 8400, verifierNote: 'Normal Day 1 pickup' },
    { submissionId: subFlagged.id, dayNumber: 4, recordedViews: 81000, deltaViews: 72600, verifierNote: 'Abnormal jump flagged for review', suspiciousFlag: true },
  ]);

  // Seed wallet transactions, withdrawal, and payment record for realistic financial ledger
  await db.insert(walletTransactions).values({
    userId: resolvedClipperOne.id,
    currency: 'INR',
    txType: 'earning_credit',
    amount: '18000.00',
    balanceAfter: '18000.00',
    submissionId: subVerified.id,
    referenceNote: 'Finalized 100,000 eligible views @ ₹180 CPM (capped at ₹18,000 max/clip)',
  });

  const [paidWithdrawal] = await db
    .insert(withdrawalRequests)
    .values({
      userId: resolvedClipperOne.id,
      currency: 'INR',
      amount: '12000.00',
      payoutMethod: 'upi',
      destinationDetails: { upiId: 'kabir.edits@okaxis' },
      status: 'paid',
      adminNotes: 'Settled via IMPS/UPI batch.',
      reviewedAt: new Date('2026-12-16T14:00:00Z'),
    })
    .returning();

  await db.insert(walletTransactions).values({
    userId: resolvedClipperOne.id,
    currency: 'INR',
    txType: 'withdrawal_hold',
    amount: '-12000.00',
    balanceAfter: '6000.00',
    withdrawalId: paidWithdrawal.id,
    referenceNote: 'Withdrawal request #' + paidWithdrawal.id + ' via UPI',
  });

  await db.insert(paymentRecords).values({
    withdrawalId: paidWithdrawal.id,
    userId: resolvedClipperOne.id,
    currency: 'INR',
    paidAmount: '12000.00',
    payoutMethod: 'upi',
    utrReference: 'UTR435190842117',
    notes: 'Confirmed settlement to kabir.edits@okaxis',
    paidAt: new Date('2026-12-16T14:12:00Z'),
  });

  // Pending withdrawal for Admin queue
  const [pendingWithdrawal] = await db
    .insert(withdrawalRequests)
    .values({
      userId: resolvedClipperOne.id,
      currency: 'INR',
      amount: '4500.00',
      payoutMethod: 'upi',
      destinationDetails: { upiId: 'kabir.edits@okaxis' },
      status: 'pending',
    })
    .returning();

  await db.insert(walletTransactions).values({
    userId: resolvedClipperOne.id,
    currency: 'INR',
    txType: 'withdrawal_hold',
    amount: '-4500.00',
    balanceAfter: '1500.00',
    withdrawalId: pendingWithdrawal.id,
    referenceNote: 'Withdrawal request #' + pendingWithdrawal.id + ' held pending review',
  });

  // Sample support ticket
  const [ticket] = await db
    .insert(supportTickets)
    .values({
      userId: resolvedClipperOne.id,
      subject: 'Clarification on hashtag placement for Kinetic Pulse',
      category: 'campaign',
      priority: 'normal',
      status: 'open',
    })
    .returning();

  await db.insert(ticketMessages).values({
    ticketId: ticket.id,
    senderId: resolvedClipperOne.id,
    senderRole: 'clipper',
    message: 'Should #KineticPulse be placed in the first line of YouTube Shorts descriptions or at the end of the caption?',
  });

  // Sample notifications
  await db.insert(notifications).values([
    {
      userId: resolvedClipperOne.id,
      title: 'Payment confirmed',
      body: '₹12,000 has been settled to kabir.edits@okaxis (Ref: UTR435190842117).',
      category: 'wallet',
      linkRoute: 'wallet',
    },
    {
      userId: resolvedBrandOne.id,
      title: 'Submission ready for tracking',
      body: 'A new clip was submitted to FounderLens Season 4.',
      category: 'submission',
      linkRoute: 'submissions',
    },
  ]);

  // Seed audit log
  await db.insert(auditLogs).values([
    {
      actorEmail: 'system',
      actorRole: 'system',
      action: 'marketplace.seeded',
      entityType: 'platform',
      entityId: 'default',
      metadata: {
        campaigns: insertedCampaigns.length,
        note: 'Initial TESRACT starter marketplace seeded.',
      },
    },
  ]);
}
