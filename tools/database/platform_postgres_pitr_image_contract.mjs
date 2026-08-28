import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const PITR_IMAGE_CONTRACT_LABEL = "io.foundry.postgres-pitr.contract-sha256";
export const PITR_IMAGE_CONTRACT_FILES = Object.freeze([
  "tools/database/postgres-pgbackrest/Dockerfile",
  "tools/database/postgres-pgbackrest/foundry-pgbackrest-entrypoint.sh"
]);

export async function postgresPitrImageContractSha256(root) {
  const repositoryRoot = resolve(root);
  const hash = createHash("sha256");
  for (const reference of PITR_IMAGE_CONTRACT_FILES) {
    const path = join(repositoryRoot, reference);
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size <= 0 || metadata.size > 1024 * 1024) {
      throw new Error(`PITR image contract file is invalid: ${reference}`);
    }
    const bytes = await readFile(path);
    hash.update(reference, "utf8");
    hash.update("\0", "utf8");
    hash.update(bytes);
    hash.update("\0", "utf8");
  }
  return hash.digest("hex");
}
