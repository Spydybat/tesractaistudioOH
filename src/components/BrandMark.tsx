export const TESRACT_LOGO_URL = '/assets/aistudio/a398ce68f9d6f4e0b99a9633781f48f9_5892deeb.jpg';

export function BrandMark({
  className = '',
  tone = 'auto',
  showWordmark = true,
  size = 24,
}: {
  className?: string;
  tone?: 'auto' | 'dark' | 'light';
  showWordmark?: boolean;
  size?: number;
}) {
  const textColor =
    tone === 'dark' ? 'text-white' : tone === 'light' ? 'text-black' : 'text-ink';
  const ringClass =
    tone === 'dark'
      ? 'ring-1 ring-white/15'
      : tone === 'light'
        ? 'ring-1 ring-black/10'
        : 'ring-1 ring-line-strong';
  const sizeClass =
    size >= 30
      ? 'w-9 h-9 rounded-[9px]'
      : size <= 22
        ? 'w-[26px] h-[26px] rounded-[7px]'
        : 'w-7 h-7 rounded-[8px]';

  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none ${className}`}>
      <img
        src={TESRACT_LOGO_URL}
        alt="TESRACT logo"
        className={`${sizeClass} object-cover shrink-0 ${ringClass}`}
      />
      {showWordmark && (
        <span className={`text-[18px] font-medium tracking-[-0.02em] ${textColor}`}>
          TESRACT
        </span>
      )}
    </span>
  );
}
