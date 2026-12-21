type CoachMokaAvatarProps = { mini?: boolean; speechCue?: number; speakingStill?: boolean };

/** Decorative art. The Coach trigger provides the accessible name. */
export function CoachMokaAvatar({ mini = false, speechCue = 0, speakingStill = false }: CoachMokaAvatarProps) {
  return <span className={mini ? "coach-moka-art coach-moka-head" : "coach-moka-art coach-moka-full"} aria-hidden="true">
    {!mini && (speechCue > 0 || speakingStill) && <svg key={speechCue} className="coach-moka-speech" data-still={speakingStill || undefined}
      viewBox="0 0 150 152" aria-hidden="true" focusable="false">
      <path d="M61.7 68.1H75.6Q77.4 68.1 77 70C75.9 76 72.9 79.5 68.7 79.5C64.4 79.5 61.1 75.8 60.4 70Q60.1 68.1 61.7 68.1Z" fill="#2d1409" />
    </svg>}
  </span>;
}
