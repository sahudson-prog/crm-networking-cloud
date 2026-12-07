import test from "node:test";
import assert from "node:assert/strict";
import {classifiedError,databaseFailure,safeFailure} from "../lib/server/calendarReadDiagnostic.ts";
test("only classified stages and allowlisted reasons survive, never database or provider detail",()=>{
 const hidden="private synthetic location";
 for(const [code,message,reason] of [["57014",hidden,"query_cancelled"],["57014","canceling statement due to statement timeout","timeout"],["55P03",hidden,"lock"],["P0001","CAL_STALE","CAL_STALE"],["12345",hidden,"database"],["__proto__",hidden,"database"]]){
  assert.deepEqual(safeFailure(classifiedError("calendar_database_failed",databaseFailure({code,message}))),{stage:"database",reason});
 }
 assert.deepEqual(safeFailure(Error(hidden)),{stage:"unknown"});
 const context="SQL statement: private fixture\nPL/pgSQL function shared_calendar_v1.refresh_projection(uuid,uuid) line 9 at SQL statement\nPL/pgSQL function secret_name(uuid) line 2 at RETURN";
 assert.deepEqual(safeFailure(classifiedError("calendar_database_failed",databaseFailure({code:"57014",message:"canceling statement due to statement timeout",where:context},"apply"))),
   {stage:"database",reason:"timeout",operation:"apply",frames:["refresh_projection:9"]});
 for(const stage of ["download","parse"]) assert.deepEqual(safeFailure(classifiedError(hidden,{stage,reason:hidden})),{stage,reason:undefined});
});
