import * as React from 'react';
import * as icons from 'lucide-react';
import { cn } from '../lib/cn';

export type IconName = keyof typeof icons;

export interface IconProps extends React.SVGProps<SVGSVGElement> {
  name?: string;
  icon?: React.ComponentType<{ size?: number | string; strokeWidth?: number | string; className?: string; style?: React.CSSProperties }>;
  size?: number;
  strokeWidth?: number;
}

export function Icon({
  name,
  icon: IconComponent,
  size = 16,
  strokeWidth = 2,
  className,
  ...props
}: IconProps) {
  const Comp = IconComponent || (name && name in icons ? (icons as Record<string, any>)[name] : null);
  if (!Comp) return null;
  return <Comp size={size} strokeWidth={strokeWidth} className={cn('shrink-0', className)} {...props} />;
}
