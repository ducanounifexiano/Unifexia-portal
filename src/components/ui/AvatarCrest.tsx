import { Shield, Landmark, Award, BookOpen } from 'lucide-react';
import type { AvatarPreset } from '../../types/portal';

const PRESET_META: Record<
  AvatarPreset,
  { label: string; bg: string; fg: string; Icon: typeof Shield }
> = {
  'crest-neutral': {
    label: 'Emblema Sobrio',
    bg: 'bg-surface-muted',
    fg: 'text-ink',
    Icon: Shield,
  },
  'crest-lapis': {
    label: 'Emblema Institucional Azul',
    bg: 'bg-accent/10',
    fg: 'text-accent',
    Icon: Landmark,
  },
  'crest-bronze': {
    label: 'Emblema Bronce',
    bg: 'bg-bronze/15',
    fg: 'text-bronze',
    Icon: Award,
  },
  'crest-forest': {
    label: 'Emblema Archivo',
    bg: 'bg-surface-muted',
    fg: 'text-ink-muted',
    Icon: BookOpen,
  },
};

export function AvatarCrest({
  preset,
  size = 'md',
}: {
  preset: AvatarPreset;
  size?: 'sm' | 'md';
}) {
  const meta = PRESET_META[preset] || PRESET_META['crest-neutral'];
  const Icon = meta.Icon;
  const dim = size === 'sm' ? 'h-10 w-10' : 'h-14 w-14';
  const iconDim = size === 'sm' ? 'h-4 w-4' : 'h-6 w-6';

  return (
    <div
      title={meta.label}
      className={`${dim} border border-hairline ${meta.bg} ${meta.fg} flex items-center justify-center shrink-0`}
    >
      <Icon className={iconDim} strokeWidth={1.6} aria-hidden="true" />
    </div>
  );
}

export const AVATAR_PRESET_OPTIONS: { id: AvatarPreset; label: string }[] = [
  { id: 'crest-neutral', label: PRESET_META['crest-neutral'].label },
  { id: 'crest-lapis', label: PRESET_META['crest-lapis'].label },
  { id: 'crest-bronze', label: PRESET_META['crest-bronze'].label },
  { id: 'crest-forest', label: PRESET_META['crest-forest'].label },
];
