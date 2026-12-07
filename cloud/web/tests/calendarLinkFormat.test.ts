import assert from "node:assert/strict";
import test from "node:test";
import { calendarLinkFormat } from "../lib/calendarLinkFormat.ts";

test("recognizes only supported publication formats and distinguishes public Google", () => {
  const examples = [
    ["https://calendar.google.com/calendar/ical/demo/private-test/basic.ics", "Google", "recognized"],
    ["https://calendar.google.com/calendar/ical/demo/public/basic.ics", "Google", "public-google"],
    ["https://outlook.live.com/owa/calendar/demo/id/fixture.ics", "Outlook", "recognized"],
    ["webcal://p02-caldav.icloud.com/published/2/test", "Apple", "recognized"],
    ["https://p02-caldav.icloud.com/published/2/test", "Apple", "recognized"]
  ];
  for (const [input, provider, status] of examples) assert.deepEqual(calendarLinkFormat(input), {provider, status});
  for (const input of ["not a link", "https://example.invalid/file.ics", "https://calendar.google.com.example.invalid/calendar/ical/demo/private-test/basic.ics", "http://outlook.live.com/owa/calendar/demo/id/a.ics"]) assert.deepEqual(calendarLinkFormat(input), {status:"invalid"});
  assert.deepEqual(calendarLinkFormat(" "), {status:"empty"});
});
