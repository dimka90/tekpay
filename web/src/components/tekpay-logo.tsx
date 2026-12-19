interface TekPayMarkProps {
  className?: string;
}

/**
 * Precision-cut geometric TekPay monogram matching @useTekPay's brand mark:
 * obsidian squircle, architectural T stem, 45° sky-blue corner chamfer, and
 * optically aligned verification dot on a 64×64 grid.
 */
export function TekPayMark({ className = 'h-8 w-8' }: TekPayMarkProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#0d1117" />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="15.25"
        stroke="#ffffff"
        strokeOpacity="0.1"
        strokeWidth="1.5"
      />
      <path
        d="M15 16H41.5L49 23.5V26H37V49H27V26H15V16Z"
        fill="#ffffff"
      />
      <path d="M44.2 16H49V20.8L44.2 16Z" fill="#38bdf8" />
      <circle cx="44.5" cy="44.5" r="4.5" fill="#38bdf8" />
    </svg>
  );
}

interface TekPayLogoProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_MAP = {
  xs: { mark: 'h-6 w-6', text: 'text-[14.5px]', gap: 'gap-2' },
  sm: { mark: 'h-7 w-7', text: 'text-[16.5px]', gap: 'gap-2' },
  md: { mark: 'h-8 w-8', text: 'text-[18.5px]', gap: 'gap-2.5' },
} as const;

export function TekPayLogo({ size = 'md', className = '' }: TekPayLogoProps) {
  const s = SIZE_MAP[size];
  return (
    <span className={`inline-flex items-center ${s.gap} ${className}`}>
      <TekPayMark
        className={`${s.mark} shrink-0 shadow-[0_1px_2px_rgba(13,17,23,0.16)] rounded-[25%]`}
      />
      <span
        className={`${s.text} font-bold tracking-[-0.038em] text-[#0d1117] leading-none`}
      >
        TekPay
      </span>
    </span>
  );
}

export function TekPayLoadingScreen({
  label = 'Loading TekPay',
}: {
  label?: string;
}) {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-label={label}
      className="grid min-h-dvh place-items-center bg-[#f8f9fb] px-4"
    >
      <div className="relative grid h-20 w-20 place-items-center">
        <svg
          viewBox="0 0 80 80"
          fill="none"
          aria-hidden="true"
          className="absolute inset-0 h-full w-full tekpay-ring-spin"
        >
          <circle
            cx="40"
            cy="40"
            r="36"
            stroke="#e2e8f0"
            strokeWidth="2"
          />
          <path
            d="M40 4 A36 36 0 0 1 76 40"
            stroke="#0d1117"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="76" cy="40" r="2.25" fill="#38bdf8" />
        </svg>
        <TekPayMark className="h-11 w-11 rounded-[25%] shadow-[0_6px_18px_rgba(13,17,23,0.12)] tekpay-logo-breathe" />
        <span className="sr-only">{label}</span>
      </div>
    </main>
  );
}
