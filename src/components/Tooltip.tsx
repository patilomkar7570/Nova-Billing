import type { ReactNode } from 'react';

interface TooltipProps {
  label: string;
  children: ReactNode;
  position?: 'top' | 'bottom';
}

export function Tooltip({ label, children, position = 'bottom' }: TooltipProps) {
  const posClasses =
    position === 'top'
      ? 'bottom-full mb-2 left-1/2 -translate-x-1/2 translate-y-1 group-hover/tip:translate-y-0'
      : 'top-full mt-2 left-1/2 -translate-x-1/2 -translate-y-1 group-hover/tip:translate-y-0';

  return (
    <span className="relative inline-flex group/tip">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-50 whitespace-nowrap rounded-md bg-[#0D1B3D] px-2.5 py-1 text-[11px] font-medium text-white shadow-lg border border-[#D4AF5A]/30 opacity-0 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 transition-all duration-150 ${posClasses}`}
      >
        {label}
      </span>
    </span>
  );
}
