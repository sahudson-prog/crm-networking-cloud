"use client";
import { useEffect, useRef, useState } from "react";
import type { PlanningOmission, PlanningOmissionScope, PlanningOmissionState } from "../lib/planningOmissionStore";

export type PlanningOmissionTransport = {
  read(scope: PlanningOmissionScope): Promise<PlanningOmission[]>;
  write(scope: PlanningOmissionScope, episode: string, state: PlanningOmissionState, previous: PlanningOmission | null): Promise<PlanningOmission>;
};
type Frame = {
  confirmed: ReadonlyMap<string, PlanningOmission> | null;
  pending: ReadonlyMap<string, PlanningOmissionState>;
  readFailed: boolean;
  writeFailed: boolean;
};
type Context = {
  scope: PlanningOmissionScope;
  transport: PlanningOmissionTransport;
  frame: Frame;
  readToken: number;
  revision: number;
};

export function useAccountPlanningOmissions(
  transport: PlanningOmissionTransport | undefined,
  owner: string | null,
  cycle: string | null,
) {
  const current = useRef<Context | null>(null);
  const [snapshot, setSnapshot] = useState<{ context: Context; frame: Frame } | null>(null);
  function publish(context: Context, frame: Frame) {
    if (current.current !== context) return;
    context.frame = frame;
    setSnapshot({ context, frame });
  }
  async function refresh(context: Context) {
    if (current.current !== context || context.frame.pending.size) return;
    const readToken = ++context.readToken, revision = context.revision;
    const relevant = () => current.current === context && context.readToken === readToken && context.revision === revision;
    try {
      const rows = await context.transport.read(context.scope);
      if (relevant()) publish(context, { ...context.frame, confirmed: new Map(rows.map(row => [row.episode, row])), readFailed: false });
    } catch {
      if (relevant()) publish(context, { ...context.frame, readFailed: true });
    }
  }
  useEffect(() => {
    if (!transport || !owner || !cycle) return;
    const context: Context = {
      scope: { owner, cycle }, transport, readToken: 0, revision: 0,
      frame: { confirmed: null, pending: new Map(), readFailed: false, writeFailed: false },
    };
    current.current = context;
    publish(context, context.frame);
    const update = () => { void refresh(context); };
    update();
    window.addEventListener("focus", update);
    return () => {
      window.removeEventListener("focus", update);
      if (current.current === context) current.current = null;
    };
  }, [transport, owner, cycle]);

  const context = snapshot?.context;
  const scoped = context && context.transport === transport && context.scope.owner === owner && context.scope.cycle === cycle ? snapshot.frame : null;
  async function decide(episode: string, state: PlanningOmissionState): Promise<boolean> {
    if (!context || !scoped || current.current !== context || !context.frame.confirmed || context.frame.readFailed || context.frame.pending.has(episode)) return false;
    const previous = context.frame.confirmed.get(episode) ?? null;
    const pending = new Map(context.frame.pending).set(episode, state);
    context.revision++;
    publish(context, { ...context.frame, pending, writeFailed: false });
    let result: PlanningOmission | null = null;
    try {
      const row = await context.transport.write(context.scope, episode, state, previous);
      if (row.episode === episode && row.state === state) result = row;
    } catch { /* Roll back the overlay, then check the latest accepted state. */ }
    if (current.current !== context) return false;
    const rest = new Map(context.frame.pending);
    rest.delete(episode);
    const confirmed = new Map(context.frame.confirmed);
    if (result) confirmed.set(episode, result);
    context.revision++;
    publish(context, { ...context.frame, pending: rest, confirmed, writeFailed: context.frame.writeFailed || !result });
    if (!rest.size) void refresh(context);
    return Boolean(result);
  }

  return { frame: scoped, decide, retry: () => { if (context && scoped) void refresh(context); } };
}
