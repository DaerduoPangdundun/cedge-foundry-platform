import {scanCanonicalDxfLines} from "./bridge_dwg_lines.js";

export interface CanonicalBlockInventory {
  unboundNames: string[];
  namesByHeaderHandle: ReadonlyMap<string, string>;
}

export async function inspectCanonicalBlockInventory(path: string): Promise<CanonicalBlockInventory> {
  const recordNames = new Set<string>();
  const definitionNames = new Set<string>();
  const referencedNames = new Set<string>();
  const namesByHeaderHandle = new Map<string, string>();
  const ownedStrings = new Map<string, string>();
  let section = "";
  let table = "";
  let awaitingSection = false;
  let awaitingTable = false;
  let pending: "blockRecord" | "block" | "insert" | null = null;
  let pendingName = "";
  let pendingHandle = "";
  let code: number | null = null;

  const retainString = (text: string) => {
    const existing = ownedStrings.get(text);
    if (existing !== undefined) return existing;
    // A retained string slice can keep its full decoded DXF chunk alive.
    const value = Buffer.from(text, "utf16le").toString("utf16le");
    ownedStrings.set(value, value);
    return value;
  };

  const finish = () => {
    if (pending && pendingName) {
      const name = retainString(pendingName);
      if (pending === "blockRecord") recordNames.add(name);
      else if (pending === "block") definitionNames.add(name);
      else referencedNames.add(name);
      if (pending === "blockRecord" && pendingHandle) {
        namesByHeaderHandle.set(retainString(pendingHandle), name);
      }
    }
    pending = null;
    pendingName = "";
    pendingHandle = "";
  };
  const consume = (tagCode: number, value: string) => {
    if (tagCode === 0) {
      finish();
      if (value === "SECTION") awaitingSection = true;
      else if (value === "ENDSEC") { section = ""; table = ""; }
      else if (value === "TABLE" && section === "TABLES") awaitingTable = true;
      else if (value === "ENDTAB") table = "";
      else if (value === "BLOCK_RECORD" && section === "TABLES" && table === "BLOCK_RECORD") {
        pending = "blockRecord";
      } else if (value === "BLOCK" && section === "BLOCKS") {
        pending = "block";
      } else if (value === "INSERT" && (section === "ENTITIES" || section === "BLOCKS")) {
        pending = "insert";
      }
      return;
    }
    if (awaitingSection && tagCode === 2) {
      section = value;
      awaitingSection = false;
      return;
    }
    if (awaitingTable && tagCode === 2) {
      table = value;
      awaitingTable = false;
      return;
    }
    if (pending && tagCode === 2 && !pendingName) pendingName = value;
    if (pending === "blockRecord" && tagCode === 5 && !pendingHandle) {
      const handle = value.trim().toUpperCase();
      if (!/^[0-9A-F]+$/u.test(handle)) {
        throw new Error("canonical DXF BLOCK_RECORD has an invalid handle");
      }
      pendingHandle = handle;
    }
  };

  await scanCanonicalDxfLines(path, { encoding: "utf8" }, (line) => {
    if (code === null) {
      const parsed = Number(line.trim());
      if (!Number.isSafeInteger(parsed)) {
        throw new Error("canonical DXF contains an invalid group code");
      }
      code = parsed;
    } else {
      consume(code, line);
      code = null;
    }
  });
  if (code !== null) throw new Error("canonical DXF ends with a dangling group code");
  finish();
  const result = [...recordNames]
    .filter((name) => referencedNames.has(name) && !definitionNames.has(name))
    .sort();
  if (result.length > 10_000) {
    throw new Error("canonical DXF has too many referenced BLOCK_RECORDs without BLOCK bodies");
  }
  return { unboundNames: result, namesByHeaderHandle };
}
