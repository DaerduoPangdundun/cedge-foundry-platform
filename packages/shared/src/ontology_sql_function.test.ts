import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bindOntologySqlFunctionQuery,
  parseOntologySqlFunctionSource
} from "./ontology_sql_function.js";

describe("Ontology SQL Function source", () => {
  it("parses official DECLARE parameters and a read-only query", () => {
    const source = parseOntologySqlFunctionSource(`
      DECLARE @animalParam STRING = 'dog';
      DECLARE @minimumAge INTEGER = 3;
      SELECT animal, animalType, age
      FROM \`ri.ontology.main.object-type.animals\`
      WHERE animalType = @animalParam AND age >= @minimumAge;
    `);

    assert.deepEqual(source.parameters, [{
      name: "animalParam",
      inputId: "animalParam",
      sqlType: "STRING",
      valueType: "string",
      defaultValue: "dog"
    }, {
      name: "minimumAge",
      inputId: "minimumAge",
      sqlType: "INTEGER",
      valueType: "integer",
      defaultValue: 3
    }]);
    assert.match(source.query, /^SELECT animal/);
    assert.doesNotMatch(source.query, /;\s*$/u);
  });

  it("binds parameters only as typed SQL literals", () => {
    const source = parseOntologySqlFunctionSource(`
      DECLARE @animalParam STRING = 'dog';
      SELECT animal FROM Animals WHERE animalType = @animalParam;
    `);
    const query = bindOntologySqlFunctionQuery(source, {
      animalParam: "dog' OR 1 = 1 --"
    });

    assert.equal(
      query,
      "SELECT animal FROM Animals WHERE animalType = 'dog'' OR 1 = 1 --'"
    );
  });

  it("does not substitute parameter-like text inside strings, identifiers, or comments", () => {
    const source = parseOntologySqlFunctionSource(`
      DECLARE @animalParam STRING = 'dog';
      SELECT '@animalParam' AS label, \`@literal\`
      FROM Animals -- @ignored
      WHERE animalType = @animalParam;
    `);
    const query = bindOntologySqlFunctionQuery(source, { animalParam: "cat" });

    assert.match(query, /SELECT '@animalParam' AS label, `@literal`/u);
    assert.match(query, /-- @ignored/u);
    assert.match(query, /animalType = 'cat'/u);
  });

  it("fails closed for undeclared, unused, non-literal, and mutating sources", () => {
    assert.throws(
      () => parseOntologySqlFunctionSource("SELECT * FROM Animals WHERE animalType = @missing"),
      /not declared/u
    );
    assert.throws(
      () => parseOntologySqlFunctionSource("DECLARE @unused STRING = 'dog'; SELECT * FROM Animals"),
      /declared but not used/u
    );
    assert.throws(
      () => parseOntologySqlFunctionSource("DECLARE @fragment STRING = lower('dog'); SELECT * FROM Animals WHERE animalType = @fragment"),
      /DECLARE @name TYPE = literal/u
    );
    assert.throws(
      () => parseOntologySqlFunctionSource("DELETE FROM Animals"),
      /read-only SELECT/u
    );
    assert.throws(
      () => parseOntologySqlFunctionSource("WITH deleted AS (DELETE FROM Animals) SELECT * FROM deleted"),
      /cannot contain DELETE/u
    );
  });
});
