type CoachMokaAvatarProps = { mini?: boolean; speechCue?: number };

/** Decorative art. The Coach trigger provides the accessible name. */
export function CoachMokaAvatar({ mini = false, speechCue = 0 }: CoachMokaAvatarProps) {
  return <span className={mini ? "coach-moka-art coach-moka-head" : "coach-moka-art coach-moka-full"} aria-hidden="true">{!mini && speechCue > 0 ? <span key={speechCue} className="coach-moka-speech" /> : null}</span>;
}
