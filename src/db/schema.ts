import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    role: text('role').notNull().default('clipper'), // 'admin' | 'brand' | 'clipper'
    status: text('status').notNull().default('active'), // 'active' | 'suspended'
    onboardingComplete: boolean('onboarding_complete').notNull().default(false),
    phone: text('phone').notNull().default(''),
    city: text('city').notNull().default(''),
    bio: text('bio').notNull().default(''),
    companyName: text('company_name').notNull().default(''),
    companyWebsite: text('company_website').notNull().default(''),
    companyCategory: text('company_category').notNull().default(''),
    preferredCurrency: text('preferred_currency').notNull().default('INR'), // 'INR' | 'USD'
    payoutMethod: text('payout_method').notNull().default('upi'), // 'upi' | 'bank_transfer'
    upiId: text('upi_id').notNull().default(''),
    bankAccountName: text('bank_account_name').notNull().default(''),
    bankAccountNumber: text('bank_account_number').notNull().default(''),
    bankIfsc: text('bank_ifsc').notNull().default(''),
    bankName: text('bank_name').notNull().default(''),
    isSeeded: boolean('is_seeded').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_email_unique').on(table.email)],
);

export const socialAccounts = pgTable('social_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  platform: text('platform').notNull(), // 'instagram' | 'youtube' | 'tiktok' | 'x'
  handle: text('handle').notNull(),
  profileUrl: text('profile_url').notNull(),
  followersCount: integer('followers_count').notNull().default(0),
  verified: boolean('verified').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const campaigns = pgTable('campaigns', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  brandId: integer('brand_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  brandDisplayName: text('brand_display_name').notNull().default(''),
  category: text('category').notNull(), // 'Podcast' | 'Music' | 'Gaming' | 'D2C' | 'Tech' | 'Creator' | 'Finance' | 'Sports'
  summary: text('summary').notNull(),
  description: text('description').notNull(),
  rules: text('rules').notNull(),
  prohibitedRules: text('prohibited_rules').notNull().default(''),
  allowedPlatforms: jsonb('allowed_platforms').$type<string[]>().notNull().default(['instagram', 'youtube']),
  campaignType: text('campaign_type').notNull().default('view_pay'), // 'view_pay' | 'pool'
  viewRateUnit: integer('view_rate_unit').notNull().default(1000), // View Type: e.g. 1000 or 10000 views
  currency: text('currency').notNull().default('INR'), // 'INR' | 'USD'
  cpmRate: numeric('cpm_rate', { precision: 12, scale: 2 }).notNull().default('0'), // View Type reward rate per viewRateUnit
  totalBudget: numeric('total_budget', { precision: 14, scale: 2 }).notNull(), // View Type max budget / Pool Type fixed reward pool
  spentAmount: numeric('spent_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  minViewsThreshold: integer('min_views_threshold').notNull().default(1000),
  maxPayoutPerClip: numeric('max_payout_per_clip', { precision: 12, scale: 2 }),
  poolAllocationMethod: text('pool_allocation_method').notNull().default('unconfigured'), // 'proportional' | 'rank_based' | 'unconfigured'
  poolRewardTiers: jsonb('pool_reward_tiers')
    .$type<Array<{ rank: number; label: string; amount: number }>>()
    .notNull()
    .default([]),
  poolIndividualCap: numeric('pool_individual_cap', { precision: 12, scale: 2 }),
  poolMinViewsPerClipper: integer('pool_min_views_per_clipper').notNull().default(0),
  poolDistributedAt: timestamp('pool_distributed_at'),
  poolDistributedById: integer('pool_distributed_by_id').references(() => users.id, { onDelete: 'set null' }),
  poolDistributionStatus: text('pool_distribution_status').notNull().default('open'), // 'open' | 'distributed'
  paymentTypeNeedsReview: boolean('payment_type_needs_review').notNull().default(false),
  paymentTypeReviewNote: text('payment_type_review_note').notNull().default(''),
  verificationWindowDays: integer('verification_window_days').notNull().default(7),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  status: text('status').notNull().default('draft'), // 'draft' | 'pending_approval' | 'approved' | 'published' | 'paused' | 'completed' | 'rejected'
  adminReviewNotes: text('admin_review_notes').notNull().default(''),
  coverImageKey: text('cover_image_key').notNull().default('podcast'),
  featured: boolean('featured').notNull().default(false),
  deletionRequested: boolean('deletion_requested').notNull().default(false),
  deletionReason: text('deletion_reason').notNull().default(''),
  deletionRequestedAt: timestamp('deletion_requested_at'),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const campaignChangeRequests = pgTable('campaign_change_requests', {
  id: serial('id').primaryKey(),
  campaignId: integer('campaign_id')
    .references(() => campaigns.id, { onDelete: 'cascade' })
    .notNull(),
  requestedById: integer('requested_by_id').references(() => users.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  changes: jsonb('changes').$type<Record<string, { from: unknown; to: unknown }>>().notNull().default({}),
  reason: text('reason').notNull().default(''),
  reviewNotes: text('review_notes').notNull().default(''),
  reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const campaignAssets = pgTable('campaign_assets', {
  id: serial('id').primaryKey(),
  campaignId: integer('campaign_id')
    .references(() => campaigns.id, { onDelete: 'cascade' })
    .notNull(),
  assetType: text('asset_type').notNull(), // 'upload' | 'external_link'
  assetCategory: text('asset_category').notNull().default('source_footage'), // 'reference' | 'source_footage'
  label: text('label').notNull(),
  provider: text('provider').notNull().default('TESRACT Storage'),
  externalUrl: text('external_url').notNull().default(''),
  storageKey: text('storage_key').notNull().default(''),
  originalFilename: text('original_filename').notNull().default(''),
  mimeType: text('mime_type').notNull().default(''),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  downloadCount: integer('download_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const campaignApplications = pgTable(
  'campaign_applications',
  {
    id: serial('id').primaryKey(),
    campaignId: integer('campaign_id')
      .references(() => campaigns.id, { onDelete: 'cascade' })
      .notNull(),
    clipperId: integer('clipper_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('joined'), // 'joined' | 'removed'
    note: text('note').notNull().default(''),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('campaign_applications_unique_idx').on(table.campaignId, table.clipperId),
  ],
);

export const submissions = pgTable(
  'submissions',
  {
    id: serial('id').primaryKey(),
    campaignId: integer('campaign_id')
      .references(() => campaigns.id, { onDelete: 'cascade' })
      .notNull(),
    clipperId: integer('clipper_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    socialAccountId: integer('social_account_id').references(() => socialAccounts.id, {
      onDelete: 'set null',
    }),
    platform: text('platform').notNull(), // 'instagram' | 'youtube' | 'tiktok' | 'x'
    videoUrl: text('video_url').notNull(),
    videoTitle: text('video_title').notNull().default(''),
    captionNotes: text('caption_notes').notNull().default(''),
    publishedDate: text('published_date').notNull(),
    currency: text('currency').notNull().default('INR'),
    reportedViews: integer('reported_views').notNull().default(0),
    currentTrackedViews: integer('current_tracked_views').notNull().default(0),
    finalEligibleViews: integer('final_eligible_views').notNull().default(0),
    calculatedEarnings: numeric('calculated_earnings', { precision: 12, scale: 2 }).notNull().default('0'),
    payoutModel: text('payout_model').notNull().default('view_pay'), // 'view_pay' | 'pool'
    poolRank: integer('pool_rank'),
    poolSharePercent: numeric('pool_share_percent', { precision: 8, scale: 4 }),
    verificationDay: integer('verification_day').notNull().default(0),
    status: text('status').notNull().default('submitted'), // 'submitted' | 'in_verification' | 'flagged' | 'rejected' | 'verified' | 'paid'
    fraudReason: text('fraud_reason').notNull().default(''),
    reviewNotes: text('review_notes').notNull().default(''),
    finalizedAt: timestamp('finalized_at'),
    finalizedById: integer('finalized_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('submissions_campaign_url_unique_idx').on(table.campaignId, table.videoUrl),
  ],
);

export const verificationSnapshots = pgTable('verification_snapshots', {
  id: serial('id').primaryKey(),
  submissionId: integer('submission_id')
    .references(() => submissions.id, { onDelete: 'cascade' })
    .notNull(),
  dayNumber: integer('day_number').notNull(), // 1..7
  recordedViews: integer('recorded_views').notNull(),
  deltaViews: integer('delta_views').notNull().default(0),
  proofUrl: text('proof_url').notNull().default(''),
  verifierNote: text('verifier_note').notNull().default(''),
  suspiciousFlag: boolean('suspicious_flag').notNull().default(false),
  recordedById: integer('recorded_by_id').references(() => users.id, { onDelete: 'set null' }),
  recordedAt: timestamp('recorded_at').defaultNow().notNull(),
});

export const withdrawalRequests = pgTable('withdrawal_requests', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  currency: text('currency').notNull(), // 'INR' | 'USD'
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  payoutMethod: text('payout_method').notNull(), // 'upi' | 'bank_transfer'
  destinationDetails: jsonb('destination_details').$type<{
    upiId?: string;
    bankAccountName?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankName?: string;
  }>().notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'processing' | 'paid' | 'rejected'
  adminNotes: text('admin_notes').notNull().default(''),
  reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const walletTransactions = pgTable('wallet_transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  currency: text('currency').notNull(), // 'INR' | 'USD'
  txType: text('tx_type').notNull(), // 'earning_credit' | 'withdrawal_hold' | 'withdrawal_paid' | 'withdrawal_refund' | 'admin_adjustment'
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(), // signed numeric string
  balanceAfter: numeric('balance_after', { precision: 14, scale: 2 }).notNull(),
  submissionId: integer('submission_id').references(() => submissions.id, { onDelete: 'set null' }),
  withdrawalId: integer('withdrawal_id').references(() => withdrawalRequests.id, {
    onDelete: 'set null',
  }),
  referenceNote: text('reference_note').notNull().default(''),
  createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const paymentRecords = pgTable('payment_records', {
  id: serial('id').primaryKey(),
  withdrawalId: integer('withdrawal_id')
    .references(() => withdrawalRequests.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  currency: text('currency').notNull(),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull(),
  payoutMethod: text('payout_method').notNull(),
  utrReference: text('utr_reference').notNull(),
  notes: text('notes').notNull().default(''),
  confirmedById: integer('confirmed_by_id').references(() => users.id, { onDelete: 'set null' }),
  paidAt: timestamp('paid_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').notNull().default('system'), // 'campaign' | 'submission' | 'wallet' | 'support' | 'system'
  linkRoute: text('link_route').notNull().default(''),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  subject: text('subject').notNull(),
  category: text('category').notNull().default('general'), // 'general' | 'campaign' | 'verification' | 'payout' | 'technical'
  priority: text('priority').notNull().default('normal'), // 'low' | 'normal' | 'high'
  status: text('status').notNull().default('open'), // 'open' | 'in_progress' | 'resolved' | 'closed'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ticketMessages = pgTable('ticket_messages', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id')
    .references(() => supportTickets.id, { onDelete: 'cascade' })
    .notNull(),
  senderId: integer('sender_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  senderRole: text('sender_role').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull().default('system'),
  actorRole: text('actor_role').notNull().default('system'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique().default('default'),
  usdToInrRate: doublePrecision('usd_to_inr_rate').notNull().default(84.0),
  verificationWindowDays: integer('verification_window_days').notNull().default(7),
  minWithdrawalInr: numeric('min_withdrawal_inr', { precision: 12, scale: 2 }).notNull().default('500.00'),
  minWithdrawalUsd: numeric('min_withdrawal_usd', { precision: 12, scale: 2 }).notNull().default('10.00'),
  allowBrandRegistration: boolean('allow_brand_registration').notNull().default(true),
  allowClipperRegistration: boolean('allow_clipper_registration').notNull().default(true),
  platformAnnouncement: text('platform_announcement').notNull().default(''),
  supportEmail: text('support_email').notNull().default('ops@tesract.in'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const faqs = pgTable('faqs', {
  id: serial('id').primaryKey(),
  groupName: text('group_name').notNull(), // 'General' | 'Clippers' | 'Brands'
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  published: boolean('published').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
