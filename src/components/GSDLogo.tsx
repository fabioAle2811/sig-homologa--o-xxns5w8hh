import React from 'react'
import { cn } from '@/lib/utils'

interface GSDLogoProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md' | 'lg'
}

export function GSDLogo({ size = 'md', className, ...props }: GSDLogoProps) {
  const sizeClasses = {
    sm: 'w-8 h-8 min-w-8 min-h-8 max-w-8 max-h-8 text-xs',
    md: 'w-9 h-9 min-w-9 min-h-9 max-w-9 max-h-9 text-sm',
    lg: 'w-14 h-14 min-w-14 min-h-14 max-w-14 max-h-14 text-xl',
  }

  return (
    <div
      className={cn(
        'aspect-square shrink-0 rounded-lg bg-sidebar-primary text-sidebar-primary-foreground font-black tracking-tighter flex items-center justify-center select-none shadow-sm overflow-hidden',
        sizeClasses[size],
        className,
      )}
      aria-label="Grupo Santo Disco"
      {...props}
    >
      <span className="font-extrabold tracking-tight leading-none select-none">GSD</span>
    </div>
  )
}

export default GSDLogo
