import assert from "node:assert/strict";
import test from "node:test";
import { operationalApplicationFocusFromUrl } from "./applications.js";

test("operational application focus requires a complete scoped identity", () => {
  assert.deepEqual(
    operationalApplicationFocusFromUrl(new URL(
      "http://localhost/api/operational-apps/app/situation?focusObjectSetId=set-one&focusObjectTypeId=PortCall&focusObjectId=call-one"
    )),
    { objectSetId: "set-one", objectTypeId: "PortCall", objectId: "call-one" }
  );
  assert.equal(
    operationalApplicationFocusFromUrl(new URL("http://localhost/api/operational-apps/app/situation")),
    undefined
  );
  assert.deepEqual(
    operationalApplicationFocusFromUrl(new URL(
      "http://localhost/api/operational-apps/app/situation?focusObjectTypeId=PortCall&focusObjectId=call-one"
    )),
    { objectTypeId: "PortCall", objectId: "call-one" }
  );
  assert.throws(
    () => operationalApplicationFocusFromUrl(new URL(
      "http://localhost/api/operational-apps/app/situation?focusObjectTypeId=PortCall"
    )),
    /must be provided together/
  );
});
