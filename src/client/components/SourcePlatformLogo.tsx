import {
  sourcePlatformGroupDefinition,
  type SourcePlatformGroupDefinition,
} from '../../shared/sourceDisplay';
import type { SourcePlatformGroup } from '../../shared/types';

interface SourcePlatformLogoProps {
  group: SourcePlatformGroup;
  size?: 'sm' | 'md';
}

export function SourcePlatformLogo({
  group,
  size = 'md',
}: SourcePlatformLogoProps) {
  const definition: SourcePlatformGroupDefinition = sourcePlatformGroupDefinition(group);

  return (
    <img
      aria-hidden="true"
      alt=""
      className={`source-platform-logo source-platform-logo--${group} source-platform-logo--${size}`}
      loading="lazy"
      referrerPolicy="no-referrer"
      src={definition.logoUrl}
    />
  );
}
