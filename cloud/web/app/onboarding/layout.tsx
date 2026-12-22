"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AuthGate } from "../../components/AuthGate";
import { Shell } from "../../components/Shell";

// Keep the authenticated shell mounted between guided steps. The intro has its own gate.
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/onboarding" || pathname === "/onboarding/") return children;
  return <AuthGate><Shell>{children}</Shell></AuthGate>;
}
