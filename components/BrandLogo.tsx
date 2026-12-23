'use client';

import { cn } from '@/lib/utils';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
  className?: string;
}

export function BrandLogo({ size = 'md', animated = true, className }: BrandLogoProps) {
  const iconSizes = {
    sm: 'w-8 h-8 rounded-lg',
    md: 'w-10 h-10 rounded-xl',
    lg: 'w-12 h-12 rounded-2xl',
  };

  const textSizes = {
    sm: 'text-lg',
    md: 'text-xl',
    lg: 'text-2xl',
  };

  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <div
        className={cn(
          'relative flex items-center justify-center bg-gradient-to-br from-amber-400 via-orange-500 to-violet-600 shadow-glow',
          iconSizes[size]
        )}
      >
        <div className="flex items-end gap-[3px] h-4">
          <span
            className={cn(
              'w-[3px] h-full bg-night-950 rounded-full origin-bottom',
              animated ? 'animate-eq-1' : 'scale-y-50'
            )}
          />
          <span
            className={cn(
              'w-[3px] h-full bg-night-950 rounded-full origin-bottom',
              animated ? 'animate-eq-2' : 'scale-y-100'
            )}
          />
          <span
            className={cn(
              'w-[3px] h-full bg-night-950 rounded-full origin-bottom',
              animated ? 'animate-eq-3' : 'scale-y-75'
            )}
          />
          <span
            className={cn(
              'w-[3px] h-full bg-night-950 rounded-full origin-bottom',
              animated ? 'animate-eq-4' : 'scale-y-40'
            )}
          />
        </div>
      </div>
      <span className={cn('font-extrabold tracking-tight text-white', textSizes[size])}>
        Vibe<span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-400 to-orange-500">Drop</span>
      </span>
    </div>
  );
}
