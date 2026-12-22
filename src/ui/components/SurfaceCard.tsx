import type { ReactNode } from 'react';

export interface SurfaceCardProps {
  children: ReactNode;
  className?: string;
}

export function SurfaceCard({ children, className }: SurfaceCardProps) {
  const classes = className ? `surface-card tactile-card ${className}` : 'surface-card tactile-card';
  return <section className={classes}>{children}</section>;
}
