import assert from "node:assert/strict";
import test from "node:test";
import { textParts } from "../lib/formatted-text.ts";
import { hasPassed } from "../lib/interview-time.ts";
import { outcomeUnknown } from "../server/email-outcome.ts";
import { knownStages, knownStates, listAddress } from "../server/list-address.ts";

test("job texts become headings, lists and paragraphs, and nothing typed is lost", () => {
  assert.deepEqual(textParts("Hello\r\nthere\n\n# Tasks\n- One\n- Two\nAfter <b>all</b>"), [
    { text: "Hello\nthere" }, { heading: "Tasks" }, { list: ["One", "Two"] }, { text: "After <b>all</b>" },
  ]);
  assert.deepEqual(textParts("#1 team, 5-10 people"), [{ text: "#1 team, 5-10 people" }]);
});

test("a list address opens with what it understands", () => {
  const address = listAddress({ search: "  ana ", page: "3", stage: "applied,nonsense,offer", job: ["a,b", "c"] });
  assert.equal(address.search, "ana");
  assert.equal(address.page, 3);
  assert.deepEqual(knownStages(address.many("stage")), ["applied", "offer"]);
  assert.deepEqual(address.many("job"), ["a", "b"]);
  assert.deepEqual(knownStates(["published", "gone"]), ["published"]);
  for (const page of ["0", "-1", "1.5", "x", "999999999"]) assert.equal(listAddress({ page }).page, 1);
});

test("an interview cannot start in the past", () => {
  const now = Date.UTC(2026, 11, 30, 12);
  assert.equal(hasPassed(new Date(now - 6 * 60_000), now), true);
  assert.equal(hasPassed(new Date(now - 4 * 60_000), now), false);
});

test("an email nobody knows about can be settled, and one still on its way cannot", () => {
  const now = Date.now();
  assert.equal(outcomeUnknown({ status: "unknown", updatedAt: new Date(now) }, now), true);
  assert.equal(outcomeUnknown({ status: "sending", updatedAt: new Date(now - 31_000) }, now), true);
  assert.equal(outcomeUnknown({ status: "sending", updatedAt: new Date(now) }, now), false);
  assert.equal(outcomeUnknown({ status: "accepted", updatedAt: new Date(0) }, now), false);
});
