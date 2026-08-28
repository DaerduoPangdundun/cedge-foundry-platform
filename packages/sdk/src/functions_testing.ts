import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export interface FunctionStubObject extends Record<string, unknown> {
  readonly $apiName: string;
  readonly $primaryKey: string | number;
}

export interface FunctionTestUser {
  id: string;
  username: string;
  displayName?: string;
  email?: string;
  groupIds: string[];
}

export interface FunctionTestGroup {
  id: string;
  name?: string;
}

export interface FunctionOntologyEditSummary {
  createdObjects: FunctionStubObject[];
  modifiedObjects: Array<{
    object: FunctionStubObject;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }>;
  deletedObjects: FunctionStubObject[];
  addedLinks: Array<{ object: FunctionStubObject; property: string; linkedObject: FunctionStubObject }>;
  removedLinks: Array<{ object: FunctionStubObject; property: string; unlinkedObject: FunctionStubObject }>;
}

export interface FunctionDebugResult<T> {
  ok: boolean;
  output?: T;
  error?: string;
  durationMs: number;
  logs: string[];
  edits: FunctionOntologyEditSummary;
}

export interface FunctionTestContext {
  Objects: {
    create(): Record<string, (primaryKey: string | number, properties?: Record<string, unknown>) => FunctionStubObject>;
    search(): Record<string, () => FunctionObjectSetStub>;
    byObjectType(apiName: string): FunctionStubObject[];
    delete(object: FunctionStubObject): void;
    clear(): void;
  };
  Users: {
    createUser(user: Omit<FunctionTestUser, "groupIds"> & { groupIds?: string[] }): FunctionTestUser;
    createGroup(group: FunctionTestGroup): FunctionTestGroup;
    getUserByIdAsync(id: string): Promise<FunctionTestUser | undefined>;
    getGroupByIdAsync(id: string): Promise<FunctionTestGroup | undefined>;
    getCurrentUser(): FunctionTestUser | undefined;
    setCurrentUser(id?: string): void;
    clear(): void;
  };
  Uuid: {
    random(): string;
    setSupplier(supplier?: () => string): void;
  };
  Timestamp: {
    now(): Date;
    setNow(value?: string | Date): void;
  };
  LocalDate: {
    now(): string;
    setNow(value?: string | Date): void;
  };
  whenObjectSet<T>(expression: FunctionObjectSetExpression<T>): {
    thenReturn(value: T): void;
  };
  verifyOntologyEditFunction<T>(
    operation: () => T | Promise<T>
  ): FunctionOntologyEditVerification<T> | Promise<FunctionOntologyEditVerification<T>>;
  debug<T>(operation: () => T | Promise<T>): Promise<FunctionDebugResult<T>>;
  reset(): void;
}

export interface FunctionObjectSetExpression<T> extends PromiseLike<T> {
  readonly key: string;
  evaluate(): Promise<T>;
}

export class FunctionObjectSetStub {
  constructor(
    private readonly context: FunctionsTestRuntime,
    readonly apiName: string,
    private readonly values?: FunctionStubObject[]
  ) {}

  all(): FunctionObjectSetExpression<FunctionStubObject[]> {
    return this.expression("all", () => this.items());
  }

  takeAsync(limit: number): FunctionObjectSetExpression<FunctionStubObject[]> {
    if (!Number.isInteger(limit) || limit < 0) throw new Error("ObjectSet take limit must be a non-negative integer");
    return this.expression(`take:${limit}`, () => this.items().slice(0, limit));
  }

  sum(selector: (object: FunctionStubObject) => unknown): FunctionObjectSetExpression<number> {
    return this.expression("sum", () => this.items().reduce((total, object) => {
      const value = selector(object);
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error("ObjectSet sum selector must return finite numbers");
      }
      return total + value;
    }, 0));
  }

  count(): FunctionObjectSetExpression<number> {
    return this.expression("count", () => this.items().length);
  }

  filter(predicate: (object: FunctionStubObject) => boolean): FunctionObjectSetStub {
    return new FunctionObjectSetStub(this.context, this.apiName, this.items().filter(predicate));
  }

  orderBy(
    selector: (object: FunctionStubObject) => string | number,
    direction: "asc" | "desc" = "asc"
  ): FunctionObjectSetStub {
    const multiplier = direction === "asc" ? 1 : -1;
    const ordered = [...this.items()].sort((left, right) => {
      const a = selector(left);
      const b = selector(right);
      return (a < b ? -1 : a > b ? 1 : 0) * multiplier;
    });
    return new FunctionObjectSetStub(this.context, this.apiName, ordered);
  }

  private items(): FunctionStubObject[] {
    return this.values ? [...this.values] : this.context.objectsByType(this.apiName);
  }

  private expression<T>(operation: string, fallback: () => T): FunctionObjectSetExpression<T> {
    const key = `${this.apiName}:${operation}`;
    const evaluate = async () => this.context.objectSetResult(key, fallback);
    return {
      key,
      evaluate,
      then: (resolve, reject) => evaluate().then(resolve, reject)
    };
  }
}

export class FunctionOntologyEditVerification<T> {
  readonly #consumedCreated = new Set<FunctionStubObject>();
  readonly #consumedModified = new Set<FunctionOntologyEditSummary["modifiedObjects"][number]>();
  readonly #consumedDeleted = new Set<FunctionStubObject>();
  readonly #consumedAddedLinks = new Set<FunctionOntologyEditSummary["addedLinks"][number]>();
  readonly #consumedRemovedLinks = new Set<FunctionOntologyEditSummary["removedLinks"][number]>();

  constructor(
    readonly result: T,
    readonly edits: FunctionOntologyEditSummary
  ) {}

  createsObject(expected: Partial<FunctionStubObject>): this {
    const object = this.edits.createdObjects.find((value) =>
      !this.#consumedCreated.has(value) && partialMatch(value, expected)
    );
    if (!object) throw new Error("Expected created object was not observed");
    this.#consumedCreated.add(object);
    return this;
  }

  modifiesObject(object: FunctionStubObject, expected: Record<string, unknown>): this {
    const edit = this.edits.modifiedObjects.find((candidate) => candidate.object === object);
    if (!edit || !partialMatch(edit.after, expected)) {
      throw new Error(`Expected object ${object.$apiName}:${object.$primaryKey} to be modified`);
    }
    this.#consumedModified.add(edit);
    return this;
  }

  deletesObject(object: FunctionStubObject): this {
    if (!this.edits.deletedObjects.includes(object)) throw new Error("Expected object to be deleted");
    this.#consumedDeleted.add(object);
    return this;
  }

  addsLink(input: {
    object?: FunctionStubObject;
    property: string;
    linkedObject: FunctionStubObject;
  }): this {
    const link = this.edits.addedLinks.find((link) =>
      !this.#consumedAddedLinks.has(link)
      &&
      (!input.object || link.object === input.object)
      && link.property === input.property
      && link.linkedObject === input.linkedObject
    );
    if (!link) throw new Error(`Expected link ${input.property} to be added`);
    this.#consumedAddedLinks.add(link);
    return this;
  }

  removesLink(input: {
    object?: FunctionStubObject;
    property: string;
    unlinkedObject: FunctionStubObject;
  }): this {
    const link = this.edits.removedLinks.find((link) =>
      !this.#consumedRemovedLinks.has(link)
      &&
      (!input.object || link.object === input.object)
      && link.property === input.property
      && link.unlinkedObject === input.unlinkedObject
    );
    if (!link) throw new Error(`Expected link ${input.property} to be removed`);
    this.#consumedRemovedLinks.add(link);
    return this;
  }

  hasNoMoreEdits(): this {
    const remaining = this.edits.createdObjects.length - this.#consumedCreated.size
      + this.edits.modifiedObjects.length - this.#consumedModified.size
      + this.edits.deletedObjects.length - this.#consumedDeleted.size
      + this.edits.addedLinks.length - this.#consumedAddedLinks.size
      + this.edits.removedLinks.length - this.#consumedRemovedLinks.size;
    if (remaining !== 0) {
      throw new Error(`Expected no more Ontology edits, observed ${remaining}`);
    }
    return this;
  }
}

export function createFunctionsTestContext(): FunctionTestContext {
  const runtime = new FunctionsTestRuntime();
  return runtime.publicContext();
}

class FunctionsTestRuntime {
  readonly #objects = new Map<string, Map<string, FunctionStubObject>>();
  readonly #deleted = new Set<FunctionStubObject>();
  readonly #users = new Map<string, FunctionTestUser>();
  readonly #groups = new Map<string, FunctionTestGroup>();
  readonly #objectSetResults = new Map<string, unknown>();
  #currentUserId?: string;
  #uuidSupplier: () => string = randomUUID;
  #timestamp?: Date;
  #localDate?: string;

  publicContext(): FunctionTestContext {
    const create = new Proxy({}, {
      get: (_target, apiName) => {
        if (typeof apiName !== "string") return undefined;
        return (primaryKey: string | number, properties: Record<string, unknown> = {}) =>
          this.createObject(apiName, primaryKey, properties);
      }
    }) as FunctionTestContext["Objects"]["create"] extends () => infer T ? T : never;
    const search = new Proxy({}, {
      get: (_target, apiName) => {
        if (typeof apiName !== "string") return undefined;
        return () => new FunctionObjectSetStub(this, apiName);
      }
    }) as FunctionTestContext["Objects"]["search"] extends () => infer T ? T : never;
    const context: FunctionTestContext = {
      Objects: {
        create: () => create,
        search: () => search,
        byObjectType: (apiName) => this.objectsByType(apiName),
        delete: (object) => this.deleteObject(object),
        clear: () => this.clearObjects()
      },
      Users: {
        createUser: (input) => {
          const user = { ...input, groupIds: [...(input.groupIds ?? [])] };
          this.#users.set(user.id, user);
          return user;
        },
        createGroup: (group) => {
          const created = { ...group };
          this.#groups.set(group.id, created);
          return created;
        },
        getUserByIdAsync: async (id) => this.#users.get(id),
        getGroupByIdAsync: async (id) => this.#groups.get(id),
        getCurrentUser: () => this.#currentUserId ? this.#users.get(this.#currentUserId) : undefined,
        setCurrentUser: (id) => {
          if (id && !this.#users.has(id)) throw new Error(`Function test user not found: ${id}`);
          this.#currentUserId = id;
        },
        clear: () => {
          this.#users.clear();
          this.#groups.clear();
          this.#currentUserId = undefined;
        }
      },
      Uuid: {
        random: () => this.#uuidSupplier(),
        setSupplier: (supplier) => { this.#uuidSupplier = supplier ?? randomUUID; }
      },
      Timestamp: {
        now: () => new Date(this.#timestamp?.getTime() ?? Date.now()),
        setNow: (value) => { this.#timestamp = value === undefined ? undefined : validDate(value); }
      },
      LocalDate: {
        now: () => this.#localDate ?? new Date().toISOString().slice(0, 10),
        setNow: (value) => {
          this.#localDate = value === undefined ? undefined : validDate(value).toISOString().slice(0, 10);
        }
      },
      whenObjectSet: (expression) => ({
        thenReturn: (value) => { this.#objectSetResults.set(expression.key, structuredClone(value)); }
      }),
      verifyOntologyEditFunction: (operation) => this.verify(operation),
      debug: (operation) => this.debug(operation),
      reset: () => {
        this.clearObjects();
        context.Users.clear();
        this.#objectSetResults.clear();
        this.#uuidSupplier = randomUUID;
        this.#timestamp = undefined;
        this.#localDate = undefined;
      }
    };
    return context;
  }

  objectsByType(apiName: string): FunctionStubObject[] {
    return [...(this.#objects.get(apiName)?.values() ?? [])].filter((object) => !this.#deleted.has(object));
  }

  objectSetResult<T>(key: string, fallback: () => T): T {
    return this.#objectSetResults.has(key)
      ? structuredClone(this.#objectSetResults.get(key)) as T
      : fallback();
  }

  private createObject(
    apiName: string,
    primaryKey: string | number,
    properties: Record<string, unknown>
  ): FunctionStubObject {
    if (!apiName || !["string", "number"].includes(typeof primaryKey)) {
      throw new Error("Function stub object requires an API name and string or number primary key");
    }
    const key = String(primaryKey);
    const byKey = this.#objects.get(apiName) ?? new Map<string, FunctionStubObject>();
    if (byKey.has(key) && !this.#deleted.has(byKey.get(key)!)) {
      throw new Error(`Function stub object already exists: ${apiName}:${key}`);
    }
    const object = {
      $apiName: apiName,
      $primaryKey: primaryKey,
      ...structuredClone(properties)
    } as FunctionStubObject;
    byKey.set(key, object);
    this.#objects.set(apiName, byKey);
    this.#deleted.delete(object);
    return object;
  }

  private deleteObject(object: FunctionStubObject): void {
    if (!this.objectsByType(object.$apiName).includes(object)) {
      throw new Error("Cannot delete an object outside this Function test context");
    }
    this.#deleted.add(object);
  }

  private clearObjects(): void {
    this.#objects.clear();
    this.#deleted.clear();
  }

  private verify<T>(
    operation: () => T | Promise<T>
  ): FunctionOntologyEditVerification<T> | Promise<FunctionOntologyEditVerification<T>> {
    const before = this.snapshot();
    const result = operation();
    return result instanceof Promise
      ? result.then((value) => new FunctionOntologyEditVerification(value, diffSnapshots(before, this.snapshot())))
      : new FunctionOntologyEditVerification(result, diffSnapshots(before, this.snapshot()));
  }

  private async debug<T>(operation: () => T | Promise<T>): Promise<FunctionDebugResult<T>> {
    const before = this.snapshot();
    const started = Date.now();
    const logs: string[] = [];
    const original = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    const capture = (...values: unknown[]) => logs.push(values.map(renderLogValue).join(" "));
    console.log = capture;
    console.info = capture;
    console.warn = capture;
    console.error = capture;
    try {
      const output = await operation();
      return {
        ok: true,
        output,
        durationMs: Date.now() - started,
        logs,
        edits: diffSnapshots(before, this.snapshot())
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started,
        logs,
        edits: diffSnapshots(before, this.snapshot())
      };
    } finally {
      Object.assign(console, original);
    }
  }

  private snapshot(): Snapshot {
    const objects = new Map<FunctionStubObject, Record<string, unknown>>();
    for (const byKey of this.#objects.values()) {
      for (const object of byKey.values()) {
        if (!this.#deleted.has(object)) objects.set(object, cloneObjectState(object));
      }
    }
    return { objects };
  }
}

interface Snapshot {
  objects: Map<FunctionStubObject, Record<string, unknown>>;
}

function diffSnapshots(before: Snapshot, after: Snapshot): FunctionOntologyEditSummary {
  const createdObjects = [...after.objects.keys()].filter((object) => !before.objects.has(object));
  const deletedObjects = [...before.objects.keys()].filter((object) => !after.objects.has(object));
  const modifiedObjects: FunctionOntologyEditSummary["modifiedObjects"] = [];
  const addedLinks: FunctionOntologyEditSummary["addedLinks"] = [];
  const removedLinks: FunctionOntologyEditSummary["removedLinks"] = [];
  for (const [object, beforeState] of before.objects) {
    const afterState = after.objects.get(object);
    if (!afterState) continue;
    const scalarBefore = withoutLinks(beforeState);
    const scalarAfter = withoutLinks(afterState);
    if (!isDeepStrictEqual(scalarBefore, scalarAfter)) {
      modifiedObjects.push({ object, before: beforeState, after: afterState });
    }
    for (const property of new Set([...Object.keys(beforeState), ...Object.keys(afterState)])) {
      const beforeLinks = linkValues(beforeState[property]);
      const afterLinks = linkValues(afterState[property]);
      for (const linkedObject of afterLinks) {
        if (!beforeLinks.includes(linkedObject)) addedLinks.push({ object, property, linkedObject });
      }
      for (const unlinkedObject of beforeLinks) {
        if (!afterLinks.includes(unlinkedObject)) removedLinks.push({ object, property, unlinkedObject });
      }
    }
  }
  return { createdObjects, modifiedObjects, deletedObjects, addedLinks, removedLinks };
}

function cloneObjectState(object: FunctionStubObject): Record<string, unknown> {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [
    key,
    cloneStateValue(value)
  ]));
}

function cloneStateValue(value: unknown): unknown {
  if (isStubObject(value)) return value;
  if (value instanceof Set) return new Set([...value].map((item) => isStubObject(item) ? item : structuredClone(item)));
  if (Array.isArray(value) && value.every(isStubObject)) return [...value];
  return structuredClone(value);
}

function withoutLinks(state: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).filter(([, value]) => linkValues(value).length === 0));
}

function linkValues(value: unknown): FunctionStubObject[] {
  if (isStubObject(value)) return [value];
  if (value instanceof Set) return [...value].filter(isStubObject);
  if (Array.isArray(value)) return value.filter(isStubObject);
  return [];
}

function isStubObject(value: unknown): value is FunctionStubObject {
  return typeof value === "object"
    && value !== null
    && "$apiName" in value
    && "$primaryKey" in value;
}

function partialMatch(value: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  return Object.entries(expected).every(([key, item]) => isDeepStrictEqual(value[key], item));
}

function validDate(value: string | Date): Date {
  const result = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(result.getTime())) throw new Error("Function test date is invalid");
  return result;
}

function renderLogValue(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
