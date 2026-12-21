import type { SupabaseClient } from "@supabase/supabase-js";

type OmissionClient = Pick<SupabaseClient, "auth" | "from">;
export type PlanningOmissionScope = Readonly<{ owner: string; cycle: string }>;
export type PlanningOmissionState = "omitted" | "restored";
export type PlanningOmission = Readonly<{
  key: string;
  episode: string;
  state: PlanningOmissionState;
  updatedAt: string;
}>;
type RawOmission = { user_id: string; setting_key: string; setting_value: string | null; updated_at: string };
export class PlanningOmissionError extends Error {
  readonly code: "scope_changed" | "invalid_episode" | "unavailable" | "conflict";

  constructor(code: PlanningOmissionError["code"]) {
    super(code);
    this.code = code;
    this.name = "PlanningOmissionError";
  }
}

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const uuidPattern = new RegExp("^" + uuid + "$");
const followUpPattern = new RegExp("^(?:thank:" + uuid + ":" + uuid + ":" + uuid
  + "|referral:" + uuid + ":" + uuid + "|radar:" + uuid + ":[0-9]{1,16})$");
const invitePattern = new RegExp("^invite:(" + uuid + "):(" + uuid + ")$");
const fields = "user_id,setting_key,setting_value,updated_at";
const pageSize = 100;

function namespace(scope: PlanningOmissionScope): string {
  if (!uuidPattern.test(scope.owner) || !uuidPattern.test(scope.cycle)) throw new PlanningOmissionError("scope_changed");
  return "planificar.omit.v1:" + scope.cycle + ":";
}

export function planningOmissionKey(scope: PlanningOmissionScope, episode: string): string {
  const prefix = namespace(scope);
  const invite = invitePattern.exec(episode);
  if (invite && invite[1] === scope.cycle) return prefix + "invite:" + invite[2];
  if (followUpPattern.test(episode)
    && (!episode.startsWith("radar:") || Number(episode.split(":")[2]) <= 8_640_000_000_000_000)) return prefix + episode;
  throw new PlanningOmissionError("invalid_episode");
}

function decode(scope: PlanningOmissionScope, row: RawOmission): PlanningOmission {
  const prefix = namespace(scope);
  if (row.user_id !== scope.owner || !row.setting_key.startsWith(prefix)
    || !Number.isFinite(Date.parse(row.updated_at)) || (row.setting_value !== "omitted" && row.setting_value !== "restored"))
    throw new PlanningOmissionError("unavailable");
  const suffix = row.setting_key.slice(prefix.length);
  const episode = suffix.startsWith("invite:") ? "invite:" + scope.cycle + ":" + suffix.slice("invite:".length) : suffix;
  if (planningOmissionKey(scope, episode) !== row.setting_key) throw new PlanningOmissionError("unavailable");
  return { key: row.setting_key, episode, state: row.setting_value, updatedAt: row.updated_at };
}

async function assertOwner(client: OmissionClient, scope: PlanningOmissionScope): Promise<void> {
  namespace(scope);
  const { data, error } = await client.auth.getUser();
  if (error || data.user?.id !== scope.owner) throw new PlanningOmissionError("scope_changed");
}

/** Read-only: deliberately does not read or import from browser storage. Discard stale UI responses after switching owner/cycle. */
export async function readPlanningOmissions(client: OmissionClient, scope: PlanningOmissionScope): Promise<PlanningOmission[]> {
  await assertOwner(client, scope);
  const prefix = namespace(scope);
  const records: PlanningOmission[] = [];
  let after: string | undefined;
  while (true) {
    const scoped = client.from("user_settings").select(fields)
      .eq("user_id", scope.owner).like("setting_key", prefix + "%").order("setting_key").limit(pageSize);
    const { data, error } = await (after ? scoped.gt("setting_key", after) : scoped);
    if (error || !data) throw new PlanningOmissionError("unavailable");
    for (const row of data) records.push(decode(scope, row));
    if (data.length < pageSize) break;
    const next = data[data.length - 1].setting_key;
    if (next === after) throw new PlanningOmissionError("unavailable");
    after = next;
  }
  await assertOwner(client, scope);
  return records;
}

/** Perform only an explicit user's current decision, never replay local browser data or stale requests. */
export async function writePlanningOmission(
  client: OmissionClient,
  scope: PlanningOmissionScope,
  episode: string,
  state: PlanningOmissionState,
  previous: PlanningOmission | null,
): Promise<PlanningOmission> {
  const key = planningOmissionKey(scope, episode);
  await assertOwner(client, scope);
  if (state !== "omitted" && state !== "restored") throw new PlanningOmissionError("invalid_episode");
  if (previous && (previous.key !== key || previous.episode !== episode || !Number.isFinite(Date.parse(previous.updatedAt))))
    throw new PlanningOmissionError("conflict");

  // An identical write is a verified no-op: it must not move the restoration timestamp.
  const request = previous?.state === state
    ? client.from("user_settings").select(fields).eq("user_id", scope.owner).eq("setting_key", key)
      .eq("updated_at", previous.updatedAt).eq("setting_value", state)
    : previous
      ? client.from("user_settings").update({ setting_value: state }).eq("user_id", scope.owner).eq("setting_key", key)
        .eq("updated_at", previous.updatedAt).eq("setting_value", previous.state).select(fields)
      : client.from("user_settings").upsert({ user_id: scope.owner, setting_key: key, setting_value: state },
        { onConflict: "user_id,setting_key", ignoreDuplicates: true }).select(fields);
  const { data, error } = await request.maybeSingle();
  await assertOwner(client, scope);
  if (error) throw new PlanningOmissionError("unavailable");
  if (!data) throw new PlanningOmissionError("conflict");
  const decision = decode(scope, data);
  if (decision.key !== key || decision.state !== state) throw new PlanningOmissionError("unavailable");
  return decision;
}
