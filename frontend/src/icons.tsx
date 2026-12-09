// Icons: Gravity UI, the icon set HeroUI uses (bundled, no network access needed).
// The app keeps its own names, so screens do not depend on the icon package.

import {
  ArrowRightFromSquare,
  ArrowsRotateRight,
  ArrowUp,
  Bars,
  BellDot,
  ChartColumn,
  Check,
  ChevronRight,
  Clock,
  DisplayPulse,
  Globe,
  LayoutCellsLarge,
  Magnifier,
  Moon,
  PersonPlus,
  Persons,
  QrCode,
  Stethoscope,
  Sun,
  VolumeFill,
  VolumeXmarkFill,
} from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

type IconProps = { size?: number; className?: string };

/** One of the Gravity icons at the app's size, hidden from screen readers (the label says it). */
function icon(Glyph: ComponentType<SVGProps<SVGSVGElement>>) {
  return function AppIcon({ size = 20, className }: IconProps) {
    return <Glyph width={size} height={size} className={className} aria-hidden="true" focusable="false" />;
  };
}

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="var(--brand)" />
      <path d="M13 8h6v5h5v6h-5v5h-6v-5H8v-6h5z" fill="#ffffff" />
    </svg>
  );
}

export const AdmissionsIcon = icon(PersonPlus);
export const PostIcon = icon(BellDot);
export const WardsIcon = icon(LayoutCellsLarge);
export const SimulatorIcon = icon(DisplayPulse);
export const ReviewsIcon = icon(Stethoscope);
export const LogoutIcon = icon(ArrowRightFromSquare);
export const SunIcon = icon(Sun);
export const MoonIcon = icon(Moon);
export const SoundOnIcon = icon(VolumeFill);
export const SoundOffIcon = icon(VolumeXmarkFill);
export const BadgeIcon = icon(QrCode);
export const CheckIcon = icon(Check);
export const SearchIcon = icon(Magnifier);
export const ClockIcon = icon(Clock);
export const ArrowUpIcon = icon(ArrowUp);
export const AssignmentsIcon = icon(Persons);
export const ReportIcon = icon(ChartColumn);
export const RefreshIcon = icon(ArrowsRotateRight);
export const ChevronIcon = icon(ChevronRight);
export const MenuIcon = icon(Bars);
export const LanguageIcon = icon(Globe);
