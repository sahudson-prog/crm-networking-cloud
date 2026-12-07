import {classifiedError,databaseFailure} from "./calendarReadDiagnostic.ts";
import { X509Certificate } from "node:crypto";
import { checkServerIdentity } from "node:tls";
import { Pool, type PoolConfig } from "pg";
import type { ManualPort } from "./sharedCalendarStore.ts";

import { devOrigin, devProject, prodProject, productionCalendarRuntime } from "../sharedCalendarEnvironment.ts";
export { devOrigin, devProject, prodOrigin, productionCalendarRuntime } from "../sharedCalendarEnvironment.ts";
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const role = "cc_calendar_runtime";
function projectFor(env: NodeJS.ProcessEnv) {
  if (productionCalendarRuntime(env)) return prodProject;
  if (env.NEXT_PUBLIC_SUPABASE_URL === devOrigin && env.VERCEL_ENV !== "production" && !env.SHARED_CALENDAR_PROD_MANUAL) return devProject;
  throw invalid();
}
const pooler = /^aws-[0-9]+-[a-z0-9]+(?:-[a-z0-9]+)+\.pooler\.supabase\.com$/;
const invalid = () => new Error("calendar_runtime_config");

export function calendarPoolConfig(env: NodeJS.ProcessEnv): PoolConfig {
  const project = projectFor(env);
  const direct = "db." + project + ".supabase.co";
  const host = env.SHARED_CALENDAR_DB_HOST;
  const port = env.SHARED_CALENDAR_DB_PORT ?? "5432";
  const ca = env.SHARED_CALENDAR_DB_CA_PEM;
  const password = env.SHARED_CALENDAR_DB_PASSWORD;
  if (!host || !password || !ca ||
      env.PGOPTIONS || env.NODE_PG_FORCE_NATIVE || env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
      !(host === direct ? port === "5432" : pooler.test(host) && ["5432", "6543"].includes(port))) throw invalid();
  try { new X509Certificate(ca); } catch { throw invalid(); }
  return {
    host, port: Number(port), user: host === direct ? role : role + "." + project,
    password, database: "postgres", application_name: "coffeecito_shared_calendar",
    ssl: { ca, servername: host, minVersion: "TLSv1.2", rejectUnauthorized: true,
      checkServerIdentity: (_, cert) => checkServerIdentity(host, cert) },
    max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, query_timeout: 15000
  };
}

const setup = `select session_user = 'cc_calendar_runtime' and current_user = session_user as permitted,
  pg_catalog.set_config('statement_timeout','12000',true), pg_catalog.set_config('lock_timeout','3000',true),
  pg_catalog.set_config('search_path','pg_catalog',true)`;
const manual = "select shared_calendar_v1.manual_request($1::uuid,$2::text,$3::jsonb) as result";

export function portForOwner(pool: Pick<Pool, "connect">, owner: string): ManualPort {
  if (!uuid.test(owner)) throw invalid();
  return async <T>(operation: string, data: object): Promise<T> => {
    if (!["audience_status", "connect", "claim", "rewrap", "apply","manager_status","manager_list","manager_save","manager_edit","manager_options","removal_scope","source_hint","source_edit","source_list","profile_lines","claim_due","claim_active","read_error"].includes(operation)) throw new Error("calendar_operation_invalid");
    let payload: string;
    try { payload = JSON.stringify(data); } catch { throw new Error("calendar_payload_invalid"); }
    if (typeof payload !== "string" || Buffer.byteLength(payload) > 12 * 1024 * 1024) throw new Error("calendar_payload_limit");

    let client, committed = false;
    try {
      client = await pool.connect();
      await client.query("BEGIN");
      const identity = await client.query(setup);
      if (identity.rows[0]?.permitted !== true) throw invalid();
      const {rows} = await client.query<{result: T}>(manual, [owner, operation, payload]);
      if (rows.length !== 1 || !rows[0].result) throw new Error();
      await client.query("COMMIT");
      committed = true;
      return rows[0].result;
    } catch (error) {
      const pgError=error as {code?:string;schema?:string;table?:string;constraint?:string}|null;
      if(operation==="connect" && pgError?.code==="23505" && pgError.schema==="shared_calendar_v1" &&
        pgError.table==="source" && pgError.constraint==="one_connected_feed_per_owner")throw Error("calendar_slot_occupied");
      // A lost COMMIT reply is not proof of rollback. Never replay the mutation here.
      throw classifiedError("calendar_database_failed",databaseFailure(error,operation));
    } finally {
      // On failure discard the socket, including any still-open transaction.
      client?.release(!committed);
    }
  };
}

let sharedPool: Pool | undefined;
export function bindManual(owner: string, env: NodeJS.ProcessEnv): ManualPort {
  projectFor(env);
  if (!uuid.test(owner)) throw invalid();
  if (!sharedPool) {
    sharedPool = new Pool(calendarPoolConfig(env));
    // pg-pool evicts a broken idle client; its raw error may contain connection details.
    sharedPool.on("error", () => {});
  }
  return portForOwner(sharedPool, owner);
}
