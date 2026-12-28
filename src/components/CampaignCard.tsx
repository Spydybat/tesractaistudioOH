import { ArrowRight } from 'lucide-react';
import {
  STATUS_LABELS,
  convertToUsdDisplay,
  formatUsdCompact,
  formatUsdReward,
  formatViewRateUnit,
  type CampaignItem,
} from '../lib/domain.ts';
import { CampaignCover } from './UiPrimitives.tsx';

export function CampaignCard({
  campaign,
  usdToInrRate,
  onSelect,
  actionLabel = 'View Campaign',
  actionVariant = 'outline',
}: {
  campaign: CampaignItem;
  usdToInrRate: number;
  onSelect: (campaign: CampaignItem) => void;
  actionLabel?: string;
  actionVariant?: 'outline' | 'primary';
}) {
  const isPool = campaign.campaignType === 'pool';
  const needsReview = Boolean(campaign.paymentTypeNeedsReview);
  const viewUnit = campaign.viewRateUnit && campaign.viewRateUnit > 0 ? campaign.viewRateUnit : 1000;
  const rateUsd = convertToUsdDisplay(campaign.cpmRate, campaign.currency, usdToInrRate);
  const budgetUsd = convertToUsdDisplay(campaign.totalBudget, campaign.currency, usdToInrRate);
  const earnedUsd = convertToUsdDisplay(campaign.clippersEarned ?? 0, campaign.currency, usdToInrRate);
  const distributedUsd = isPool
    ? convertToUsdDisplay(campaign.spentAmount, campaign.currency, usdToInrRate)
    : earnedUsd;
  const progressValue = isPool ? distributedUsd : earnedUsd;
  const progressPct =
    budgetUsd > 0 ? Math.min(100, Number(((progressValue / budgetUsd) * 100).toFixed(2))) : 0;
  const formattedPct =
    progressPct === 0 ? '0%' : `${progressPct.toFixed(progressPct % 1 === 0 ? 0 : 2)}%`;
  const statusLabel = STATUS_LABELS[campaign.status] ?? campaign.status;

  const poolMethodText = needsReview
    ? 'Needs Type Review'
    : campaign.poolAllocationMethod === 'rank_based'
      ? 'Rank-Based Pool'
      : campaign.poolAllocationMethod === 'proportional'
        ? 'Proportional Pool'
        : 'Fixed Pool';

  return (
    <article
      onClick={() => onSelect(campaign)}
      className="ts-campaign-box overflow-hidden flex flex-col cursor-pointer group focus-within:ring-2 focus-within:ring-accent-aqua/60"
    >
      {/* Clear campaign banner image seamlessly fading into the glass body */}
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-inset shrink-0">
        <CampaignCover
          coverKey={campaign.coverImageKey}
          alt={campaign.title}
          className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 ts-campaign-box-scrim"
          aria-hidden="true"
        />
        <span className="absolute top-3 left-3 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium tracking-[0.01em] ts-campaign-box-status">
          {statusLabel}
        </span>
        <span className="absolute top-3 right-3 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium tracking-[0.01em] ts-campaign-box-status">
          {isPool ? 'Pool Type' : 'View Type'}
        </span>
      </div>

      {/* Centered glassmorphic card body */}
      <div className="relative z-10 flex flex-1 flex-col items-center text-center px-6 pt-3 pb-6 sm:px-7 sm:pb-7">
        <p className="text-[12.5px] font-medium tracking-[0.01em] ts-campaign-box-eyebrow truncate max-w-full">
          <span>{campaign.brandDisplayName}</span>
          <span aria-hidden="true" className="mx-1.5 opacity-60">·</span>
          <span>{campaign.category}</span>
        </p>

        <h3 className="mt-2 text-[22px] sm:text-[24px] font-semibold tracking-[-0.025em] leading-[1.2] ts-campaign-box-title text-balance line-clamp-2 min-h-[2.85rem]">
          {campaign.title}
        </h3>

        {/* Signature horizontal pill progress bar */}
        <div className="mt-5 w-full">
          <div
            className="h-3.5 w-full overflow-hidden rounded-full ts-campaign-box-track"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={
              isPool
                ? `${campaign.title} pool distribution progress`
                : `${campaign.title} budget earned progress`
            }
          >
            <div
              className="h-full rounded-full ts-campaign-box-fill transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 text-[12.5px] sm:text-[13.5px] font-medium whitespace-nowrap">
            <span className="font-mono ts-campaign-box-rate tabular-nums min-w-0 truncate">
              {isPool
                ? poolMethodText
                : `${formatUsdReward(rateUsd)} / ${formatViewRateUnit(viewUnit)}`}
            </span>
            <span className="font-mono ts-campaign-box-value tabular-nums shrink-0">
              {formatUsdCompact(progressValue)} / {formatUsdCompact(budgetUsd)}
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[12px] font-medium">
            <span className="ts-campaign-box-label">{isPool ? 'Distributed' : 'Progress'}</span>
            <span className="font-mono ts-campaign-box-value tabular-nums">{formattedPct}</span>
          </div>
        </div>

        <div className="mt-auto pt-5 w-full">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(campaign);
            }}
            className={`w-full py-3.5 px-5 text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap ${
              actionVariant === 'primary' ? 'ts-campaign-box-btn-primary' : 'ts-campaign-box-btn'
            }`}
          >
            <span>{actionLabel}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    </article>
  );
}
