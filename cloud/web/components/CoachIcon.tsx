export function CoachFace() {
  return <span className="coach-bot-head"><span className="coach-bot-eye"/><span className="coach-bot-eye"/><span className="coach-bot-mouth"/></span>;
}

export function CompactCoachFace({ speaking = false }: { speaking?: boolean } = {}) {
  return <span className="shell-coach-face" data-speaking={speaking || undefined} aria-hidden="true">
    <span className="shell-coach-art"><span className="coach-bot-antenna"/><CoachFace/></span>
  </span>;
}
