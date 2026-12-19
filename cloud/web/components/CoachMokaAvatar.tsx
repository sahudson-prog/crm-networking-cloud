type CoachMokaAvatarProps = { mini?: boolean };

/** Decorative art. The Coach trigger provides the accessible name. */
export function CoachMokaAvatar({ mini = false }: CoachMokaAvatarProps) {
  return <span className={mini ? "coach-moka-art coach-moka-head" : "coach-moka-art coach-moka-full"} aria-hidden="true" />;
}
