import type {
  ButtonHTMLAttributes,
  CSSProperties,
  HTMLAttributes,
  PointerEvent,
  ReactNode,
} from 'react';

interface SpotlightProps extends HTMLAttributes<HTMLDivElement> {
  gradientFirst?: string;
  gradientSecond?: string;
  gradientThird?: string;
  translateY?: number;
  width?: number;
  height?: number;
  smallWidth?: number;
  duration?: number;
  xOffset?: number;
}

export function Spotlight({
  className = '',
  gradientFirst = 'radial-gradient(68.54% 68.72% at 55.02% 31.46%, rgba(109, 246, 194, 0.16) 0, rgba(109, 246, 194, 0.05) 48%, rgba(109, 246, 194, 0) 82%)',
  gradientSecond = 'radial-gradient(50% 50% at 50% 50%, rgba(255, 122, 24, 0.12) 0, rgba(255, 122, 24, 0.03) 78%, transparent 100%)',
  gradientThird = 'radial-gradient(50% 50% at 50% 50%, rgba(113, 225, 255, 0.1) 0, rgba(113, 225, 255, 0.025) 78%, transparent 100%)',
  translateY = -360,
  width = 560,
  height = 1240,
  smallWidth = 240,
  duration = 8,
  xOffset = 120,
  style,
  ...props
}: SpotlightProps) {
  const spotlightStyle = {
    '--spotlight-gradient-first': gradientFirst,
    '--spotlight-gradient-second': gradientSecond,
    '--spotlight-gradient-third': gradientThird,
    '--spotlight-translate-y': `${translateY}px`,
    '--spotlight-width': `${width}px`,
    '--spotlight-height': `${height}px`,
    '--spotlight-small-width': `${smallWidth}px`,
    '--spotlight-duration': `${duration}s`,
    '--spotlight-x-offset': `${xOffset}px`,
    ...style,
  } as CSSProperties;

  return (
    <div
      aria-hidden="true"
      className={`aceternity-spotlight ${className}`.trim()}
      style={spotlightStyle}
      {...props}
    >
      <span className="aceternity-spotlight__beam aceternity-spotlight__beam--first" />
      <span className="aceternity-spotlight__beam aceternity-spotlight__beam--second" />
      <span className="aceternity-spotlight__beam aceternity-spotlight__beam--third" />
    </div>
  );
}

interface BackgroundBeamsProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function BackgroundBeams({ children, className = '', ...props }: BackgroundBeamsProps) {
  return (
    <div aria-hidden="true" className={`aceternity-beams ${className}`.trim()} {...props}>
      <span className="aceternity-beams__line aceternity-beams__line--one" />
      <span className="aceternity-beams__line aceternity-beams__line--two" />
      <span className="aceternity-beams__line aceternity-beams__line--three" />
      {children}
    </div>
  );
}

interface BentoGridProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function BentoGrid({ children, className = '', ...props }: BentoGridProps) {
  return (
    <div className={`aceternity-bento-grid ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

interface BentoGridItemProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function BentoGridItem({ children, className = '', ...props }: BentoGridItemProps) {
  return (
    <div className={`aceternity-bento-item ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

interface CardSpotlightProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  radius?: number;
  color?: string;
}

export function CardSpotlight({
  children,
  className = '',
  color = 'rgba(93, 228, 255, 0.16)',
  onPointerMove,
  radius = 420,
  style,
  ...props
}: CardSpotlightProps) {
  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--spotlight-x', `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty('--spotlight-y', `${event.clientY - rect.top}px`);
    onPointerMove?.(event);
  }

  const spotlightStyle = {
    '--card-spotlight-radius': `${radius}px`,
    '--card-spotlight-color': color,
    ...style,
  } as CSSProperties;

  return (
    <article
      className={`aceternity-card-spotlight ${className}`.trim()}
      onPointerMove={handlePointerMove}
      style={spotlightStyle}
      {...props}
    >
      {children}
    </article>
  );
}

interface MovingBorderButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  borderRadius?: string;
  duration?: number;
}

export function MovingBorderButton({
  borderRadius = '8px',
  children,
  className = '',
  duration = 2200,
  style,
  ...props
}: MovingBorderButtonProps) {
  const borderStyle = {
    '--moving-border-radius': borderRadius,
    '--moving-border-duration': `${duration}ms`,
    ...style,
  } as CSSProperties;

  return (
    <button
      className={`moving-border-button ${className}`.trim()}
      style={borderStyle}
      {...props}
    >
      <span className="moving-border-button__beam" aria-hidden="true" />
      <span className="moving-border-button__content">{children}</span>
    </button>
  );
}

interface HoverBorderGradientProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  containerClassName?: string;
  duration?: number;
  clockwise?: boolean;
}

export function HoverBorderGradient({
  children,
  className = '',
  containerClassName = '',
  duration = 1,
  clockwise = true,
  style,
  ...props
}: HoverBorderGradientProps) {
  const borderStyle = {
    '--hover-border-duration': `${duration}s`,
    '--hover-border-direction': clockwise ? 'normal' : 'reverse',
    ...style,
  } as CSSProperties;

  return (
    <button
      className={`hover-border-gradient ${containerClassName}`.trim()}
      style={borderStyle}
      {...props}
    >
      <span className={`hover-border-gradient__content ${className}`.trim()}>{children}</span>
    </button>
  );
}
