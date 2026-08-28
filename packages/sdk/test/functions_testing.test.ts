import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFunctionsTestContext } from "../src/functions_testing.js";

describe("Functions author test SDK", () => {
  it("creates typed object stubs and supports deterministic searches and aggregations", async () => {
    const test = createFunctionsTestContext();
    const first = test.Objects.create().aircraft("A-1", { capacity: 100, name: "Alpha" });
    const second = test.Objects.create().aircraft("A-2", { capacity: 50, name: "Beta" });
    assert.equal(first.$apiName, "aircraft");
    assert.deepEqual(test.Objects.byObjectType("aircraft"), [first, second]);
    const aircraft = test.Objects.search().aircraft();
    assert.equal(await aircraft.sum((object) => object.capacity), 150);
    assert.deepEqual(
      await aircraft
        .filter((object) => Number(object.capacity) >= 100)
        .orderBy((object) => String(object.name))
        .takeAsync(10),
      [first]
    );
    const expression = test.Objects.search().aircraft().sum((object) => Number(object.capacity));
    test.whenObjectSet(expression).thenReturn(999);
    assert.equal(await test.Objects.search().aircraft().sum((object) => Number(object.capacity)), 999);
  });

  it("verifies created, modified, deleted, and linked Ontology objects", async () => {
    const test = createFunctionsTestContext();
    const flight = test.Objects.create().flight("F-1", {
      status: "scheduled",
      delays: new Set()
    });
    const delay = test.Objects.create().delay("D-1");
    const obsolete = test.Objects.create().flight("F-old");
    const verification = await test.verifyOntologyEditFunction(async () => {
      flight.status = "delayed";
      (flight.delays as Set<unknown>).add(delay);
      test.Objects.create().event("E-1", { category: "delay" });
      test.Objects.delete(obsolete);
      return "done";
    });
    assert.equal(verification.result, "done");
    verification
      .createsObject({ $apiName: "event", $primaryKey: "E-1", category: "delay" })
      .modifiesObject(flight, { status: "delayed" })
      .addsLink({ object: flight, property: "delays", linkedObject: delay })
      .deletesObject(obsolete)
      .hasNoMoreEdits();
  });

  it("mocks users, groups, UUIDs, timestamps, and local dates", async () => {
    const test = createFunctionsTestContext();
    const group = test.Users.createGroup({ id: "group-one", name: "Operators" });
    const user = test.Users.createUser({
      id: "user-one",
      username: "operator",
      groupIds: [group.id]
    });
    test.Users.setCurrentUser(user.id);
    assert.equal((await test.Users.getUserByIdAsync(user.id))?.username, "operator");
    assert.equal((await test.Users.getGroupByIdAsync(group.id))?.name, "Operators");
    assert.equal(test.Users.getCurrentUser(), user);
    test.Uuid.setSupplier(() => "fixed-uuid");
    test.Timestamp.setNow("2026-07-28T12:00:00.000Z");
    test.LocalDate.setNow("2026-07-29");
    assert.equal(test.Uuid.random(), "fixed-uuid");
    assert.equal(test.Timestamp.now().toISOString(), "2026-07-28T12:00:00.000Z");
    assert.equal(test.LocalDate.now(), "2026-07-29");
  });

  it("captures logs, failures, duration, and edit evidence for local debugging", async () => {
    const test = createFunctionsTestContext();
    const result = await test.debug(() => {
      console.info("debug-value", { id: 7 });
      test.Objects.create().event("E-debug");
      throw new Error("expected failure");
    });
    assert.equal(result.ok, false);
    assert.equal(result.error, "expected failure");
    assert.deepEqual(result.logs, ['debug-value {"id":7}']);
    assert.equal(result.edits.createdObjects[0]?.$primaryKey, "E-debug");
    assert(result.durationMs >= 0);
  });
});
