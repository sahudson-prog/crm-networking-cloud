import test from "node:test";
import assert from "node:assert/strict";
import { pickCoffeeCoachCandidate } from "../lib/coffeeCoach.ts";
const transition="2026-12-02T12:00:00Z";
const now=Date.parse("2026-12-12T12:00:00Z");
const appointment={id:"p",interaction_id:"i",created_at:"2026-12-04T12:00:00Z",is_coffee_date:false,
 interactions:{id:"i",interaction_type:"calendar",occurred_at:"2026-11-24T12:00:00Z",metadata:{}}};
test("Coach uses link time, not the historical appointment date",()=>{
 assert.equal(pickCoffeeCoachCandidate([appointment],transition,now,new Set())?.interaction_id,"i");
 assert.equal(pickCoffeeCoachCandidate([{...appointment,created_at:transition}],transition,now,new Set()),null);
});
test("Coach proposes no cancelled, future, or already selected appointment",()=>{
 assert.equal(pickCoffeeCoachCandidate([appointment],transition,now,new Set(["i"])),null);
 assert.equal(pickCoffeeCoachCandidate([{...appointment,is_coffee_date:true}],transition,now,new Set()),null);
 assert.equal(pickCoffeeCoachCandidate([{...appointment,interactions:{...appointment.interactions,occurred_at:"2026-12-15T12:00:00Z"}}],transition,now,new Set()),null);
});