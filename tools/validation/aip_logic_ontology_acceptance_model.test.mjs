import assert from "node:assert/strict";
import test from "node:test";
import {
  assertActorScopedHistory,
  findPropertyRedaction,
  selectObjectVisibilityDifference,
  selectTraversal
} from "./aip_logic_ontology_acceptance_model.mjs";

test("selects the strongest object visibility difference with a concrete hidden object", () => {
  const selected = selectObjectVisibilityDifference({
    Vessel: { a: { total: 2, records: [{ objectId: "v1" }, { objectId: "v2" }] }, b: { total: 1, records: [{ objectId: "v1" }] } },
    PortCall: { a: { total: 8, records: [{ objectId: "p1" }] }, b: { total: 3, records: [] } }
  });
  assert.equal(selected.objectTypeId, "PortCall");
  assert.equal(selected.hiddenFrom, "b");
  assert.equal(selected.hiddenRecord.objectId, "p1");
});

test("detects property redaction only on a common authorized object", () => {
  assert.deepEqual(findPropertyRedaction({
    Vessel: {
      a: { records: [{ objectId: "v1", properties: { name: "A", secret: "classified" } }] },
      b: { records: [{ objectId: "v1", properties: { name: "A" } }] }
    }
  }), { objectTypeId: "Vessel", objectId: "v1", differentKeys: ["secret"] });
});

test("selects an ontology link direction from the object type", () => {
  const links = [{ id: "vessel-port", from: "Vessel", to: "Port" }];
  assert.deepEqual(selectTraversal(links, "Vessel"), { linkTypeId: "vessel-port", direction: "outgoing" });
  assert.deepEqual(selectTraversal(links, "Port"), { linkTypeId: "vessel-port", direction: "incoming" });
  assert.equal(selectTraversal(links, "Port", "vessel-port", "outgoing"), undefined);
});

test("rejects a run-history row owned by the other user", () => {
  assert.throws(() => assertActorScopedHistory([{ actor: "user-b" }], "user-a", "Logic runs"), /disclosed/);
  assert.throws(() => assertActorScopedHistory([{ actor: "someone-else" }], "user-a", "Logic runs"), /disclosed/);
  assert.deepEqual(assertActorScopedHistory([{ actor: "user-a" }, {}], "user-a", "Logic runs"), { total: 2, ownRows: 1 });
});
