import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio Furnace hash functions", () => {
  it("matches the official Spark hash examples and output types", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT MD5('Spark') AS md5_value,
               SHA('Spark') AS sha_value,
               SHA1('Spark') AS sha1_value,
               SHA2('Spark', 224) AS sha224_value,
               SHA2('Spark', 0) AS sha256_alias,
               SHA2('Spark', 256) AS sha256_value,
               SHA2('Spark', 384) AS sha384_value,
               SHA2('Spark', 512) AS sha512_value,
               CRC32('Spark') AS crc32_value
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      md5_value: "8cde774d6f7333752ed72cacddb05126",
      sha_value: "85f5955f4b27a9a4c2aab6ffe5d7189fc298b92c",
      sha1_value: "85f5955f4b27a9a4c2aab6ffe5d7189fc298b92c",
      sha224_value: "dbeab94971678d36af2195851c0f7485775a2a7c60073d62fc04549c",
      sha256_alias: "529bc3b07127ecb7e53a4dcf1991d9152c24537d919178022b2c42657f79a26b",
      sha256_value: "529bc3b07127ecb7e53a4dcf1991d9152c24537d919178022b2c42657f79a26b",
      sha384_value: "1e40b8d06c248a1cc32428c22582b6219d072283078fa140d9ad297ecadf2cabefc341b857ad36226aa8d6d79f2ab67d",
      sha512_value: "44844a586c54c9a212da1dbfe05c5f1705de1af5fda1f0d36297623249b279fd8f0ccec03f888f4fb13bf7cd83fdad58591c797f81121a23cfdd5e0897795238",
      crc32_value: 1557323817
    }]);
    assert.deepEqual(
      response.execution.result.columns.map((column) => column.type),
      ["string", "string", "string", "string", "string", "string", "string", "string", "long"]
    );
  });

  it("propagates nulls and returns null for unsupported SHA-2 lengths", async () => {
    const response = await queryService().execute({
      sql: `
        SELECT MD5(NULL) AS null_md5,
               CRC32(NULL) AS null_crc32,
               SHA2('Spark', 128) AS invalid_sha2
        FROM service_visits
        WHERE business_id = 1
      `
    }, { projectId: "project-one" });

    assert.deepEqual(response.execution.result.rows, [{
      null_md5: null,
      null_crc32: null,
      invalid_sha2: null
    }]);
  });

  it("fails closed for unsupported signatures and input types", async () => {
    for (const sql of [
      "SELECT MD5() AS value FROM service_visits",
      "SELECT SHA1(name, name) AS value FROM service_visits",
      "SELECT SHA2(name) AS value FROM service_visits",
      "SELECT SHA2(name, '256') AS value FROM service_visits",
      "SELECT CRC32(business_id) AS value FROM service_visits"
    ]) {
      await assert.rejects(
        queryService().execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          assert.equal(
            (error as { details?: { code?: string } }).details?.code,
            SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection
          );
          return true;
        },
        sql
      );
    }
  });
});

function queryService() {
  return createSqlStudioService({
    storage: { namespace: "sql-studio-hash-test" },
    persistence: fakePersistence()
  });
}
