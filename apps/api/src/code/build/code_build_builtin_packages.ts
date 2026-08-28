import { createHash } from "node:crypto";
import type {
  CodeBuildAliases,
  CodeBuildOntologyImports,
  CodeBuildSourceImports,
  CodeFile
} from "#shared/code";
import type { CodeBuildBundleFile } from "./code_build_artifact.js";

const FUNCTIONS_API = String.raw`"use strict";
class UserFacingError extends Error {
  constructor(message) {
    if (typeof message !== "string" || !message.trim()) throw new Error("UserFacingError message cannot be empty");
    super(message.trim());
    this.name = "UserFacingError";
    this.userFacing = true;
  }
}
const passthroughDecorator = () => (_target, _propertyKey, descriptor) => descriptor;
class Attachment {
  constructor(reference) { this.reference = reference; }
  readAsync() {
    if (typeof globalThis.__foundryBinaryRead !== "function") throw new Error("Governed attachment broker is unavailable.");
    return globalThis.__foundryBinaryRead("attachment", this.reference);
  }
}
const Attachments = Object.freeze({
  uploadFile(fileName, blob) {
    if (typeof globalThis.__foundryBinaryUpload !== "function") throw new Error("Governed attachment broker is unavailable.");
    return globalThis.__foundryBinaryUpload("attachment", fileName, blob);
  }
});
const FunctionsResult = Object.freeze({
  ok: value => ({ type: "ok", value }),
  err: (name, value) => ({ type: "err", error: { name, value } })
});
const isOk = result => Boolean(result) && result.type === "ok";
const isErr = result => Boolean(result) && result.type === "err";
const Timestamp = Object.freeze({ now: () => new Date().toISOString() });
module.exports = {
  Edits: passthroughDecorator,
  ChatCompletion: passthroughDecorator,
  ExternalSystems: passthroughDecorator,
  Attachment,
  Attachments,
  Function: passthroughDecorator,
  OntologyEditFunction: passthroughDecorator,
  Query: passthroughDecorator,
  FunctionsResult,
  Timestamp,
  UserFacingError,
  isOk,
  isErr
};`;

const LANGUAGE_MODEL_CONTRACTS = String.raw`"use strict";
const passthroughDecorator = () => (_target, _propertyKey, descriptor) => descriptor;
module.exports = { ChatCompletion: passthroughDecorator };`;

const LANGUAGE_MODEL_API = '"use strict"; module.exports = {};';

const FUNCTIONS_API_TYPES = String.raw`export type FunctionsError<Name extends string, Value = {}> = {
  readonly name: Name;
  readonly value: Value;
};
export type FunctionsInfrastructureError =
  | FunctionsError<"FunctionsTypeScriptExecutorService:CpuTimeoutError">
  | FunctionsError<"FunctionsTypeScriptExecutorService:WallTimeoutError">
  | FunctionsError<"FunctionsTypeScriptExecutorService:OutOfMemoryError">
  | FunctionsError<"FunctionsTypeScriptExecutorService:RuntimeError">;
export type FunctionsResult<Output, ErrorType extends FunctionsError<string, unknown>> =
  | { readonly type: "ok"; readonly value: Output }
  | { readonly type: "err"; readonly error: ErrorType | FunctionsInfrastructureError };
export declare const FunctionsResult: {
  ok<Output>(value: Output): FunctionsResult<Output, never>;
  err<Name extends string, Value>(
    name: Name,
    value: Value
  ): FunctionsResult<never, FunctionsError<Name, Value>>;
};
export declare function isOk<Output, ErrorType extends FunctionsError<string, unknown>>(
  result: FunctionsResult<Output, ErrorType>
): result is Extract<FunctionsResult<Output, ErrorType>, { type: "ok" }>;
export declare function isErr<Output, ErrorType extends FunctionsError<string, unknown>>(
  result: FunctionsResult<Output, ErrorType>
): result is Extract<FunctionsResult<Output, ErrorType>, { type: "err" }>;
export declare class UserFacingError extends Error {}
export type Integer = number;
export declare const Function: (...args: unknown[]) => MethodDecorator;
export declare const OntologyEditFunction: (...args: unknown[]) => MethodDecorator;
export declare const Query: (configuration: { apiName: string }) => MethodDecorator;
export declare const Edits: (...objectTypes: unknown[]) => MethodDecorator;
`;

const FUNCTIONS_UTILS = String.raw`"use strict";
const { randomUUID } = require("node:crypto");
module.exports = {
  Uuid: Object.freeze({ random: () => randomUUID() })
};`;

const FUNCTIONS_TESTING_LIB = String.raw`"use strict";
const ontology = require("@foundry/ontology-api");
const editDelta = (before, after) => {
  const prior = new Map(before.map(edit => [edit.id, edit]));
  const current = new Map(after.map(edit => [edit.id, edit]));
  const delta = after.filter(edit => !prior.has(edit.id));
  for (const oldEdit of before) {
    const next = current.get(oldEdit.id);
    if (!next) {
      if (oldEdit.kind === "create_object") {
        delta.push({ kind: "delete_object", objectTypeId: oldEdit.objectTypeId, objectId: oldEdit.objectId });
      } else if (oldEdit.kind === "create_link") {
        delta.push({ kind: "delete_link", linkTypeId: oldEdit.linkTypeId, source: oldEdit.source, target: oldEdit.target });
      }
      continue;
    }
    if ((oldEdit.kind === "create_object" || oldEdit.kind === "update_object")
      && JSON.stringify(oldEdit.properties || {}) !== JSON.stringify(next.properties || {})) {
      const changed = Object.fromEntries(Object.entries(next.properties || {}).filter(([key, value]) =>
        JSON.stringify(oldEdit.properties?.[key]) !== JSON.stringify(value)
      ));
      if (Object.keys(changed).length) {
        delta.push({ kind: "update_object", objectTypeId: next.objectTypeId, objectId: next.objectId, properties: changed });
      }
    }
  }
  return delta;
};
const ref = object => ({
  objectTypeId: object?.$objectType || object?.objectTypeId,
  objectId: String(object?.$primaryKey ?? object?.objectId ?? object?.id)
});
const sameRef = (left, right) =>
  left?.objectTypeId === right?.objectTypeId && String(left?.objectId) === String(right?.objectId);
const typeId = type => type?.id || type?.$objectType || type?.objectTypeId;
const partial = (actual, expected) => Object.entries(expected || {}).every(([key, value]) =>
  JSON.stringify(actual?.[key]) === JSON.stringify(value)
);
class Verification {
  constructor(result, edits) {
    this.result = result;
    this.edits = edits;
    this.consumed = new Set();
    this.createdObjects = {
      byObjectType: type => edits
        .filter(edit => edit.kind === "create_object" && edit.objectTypeId === typeId(type))
        .map(edit => ({ $objectType: edit.objectTypeId, $primaryKey: edit.objectId, ...(edit.properties || {}) }))
    };
  }
  createsObject(expected) {
    const objectTypeId = typeId(expected?.objectType);
    const edit = this.edits.find(item =>
      !this.consumed.has(item)
      && item.kind === "create_object"
      && (!objectTypeId || item.objectTypeId === objectTypeId)
      && partial(item.properties, expected?.properties || {})
    );
    if (!edit) throw new Error("Expected created object was not observed");
    this.consumed.add(edit);
    return this;
  }
  createsObjects(expected) {
    for (const item of expected || []) this.createsObject(item);
    return this;
  }
  modifiesObject(expected) {
    const target = ref(expected?.object);
    const edit = this.edits.find(item =>
      !this.consumed.has(item)
      && item.kind === "update_object"
      && sameRef(item, target)
      && partial(item.properties, expected?.properties || {})
    );
    if (!edit) throw new Error("Expected modified object was not observed");
    this.consumed.add(edit);
    return this;
  }
  modifiesObjects(expected) {
    for (const item of expected || []) this.modifiesObject(item);
    return this;
  }
  deletesObject(object) {
    const target = ref(object);
    const edit = this.edits.find(item =>
      !this.consumed.has(item) && item.kind === "delete_object" && sameRef(item, target)
    );
    if (!edit) throw new Error("Expected deleted object was not observed");
    this.consumed.add(edit);
    return this;
  }
  addsLink(input) {
    const value = typeof input === "function" ? input(this) : input;
    const link = value?.link;
    const target = ref(value?.linkedObject);
    const edit = this.edits.find(item =>
      !this.consumed.has(item)
      && item.kind === "create_link"
      && (!link?.$linkTypeId || item.linkTypeId === link.$linkTypeId)
      && (!link?.$source || sameRef(item.source, link.$source))
      && sameRef(item.target, target)
    );
    if (!edit) throw new Error("Expected added link was not observed");
    this.consumed.add(edit);
    return this;
  }
  addsLinks(input) {
    const values = typeof input === "function" ? input(this) : input;
    for (const value of values || []) this.addsLink(value);
    return this;
  }
  removesLink(input) {
    const value = typeof input === "function" ? input(this) : input;
    const link = value?.link;
    const target = ref(value?.unlinkedObject);
    const edit = this.edits.find(item =>
      !this.consumed.has(item)
      && item.kind === "delete_link"
      && (!link?.$linkTypeId || item.linkTypeId === link.$linkTypeId)
      && (!link?.$source || sameRef(item.source, link.$source))
      && sameRef(item.target, target)
    );
    if (!edit) throw new Error("Expected removed link was not observed");
    this.consumed.add(edit);
    return this;
  }
  removesLinks(input) {
    const values = typeof input === "function" ? input(this) : input;
    for (const value of values || []) this.removesLink(value);
    return this;
  }
  hasNoMoreEdits(options = {}) {
    const ignored = edit =>
      (edit.kind === "create_object" && options.ignoreExtraCreatedObjects)
      || (edit.kind === "update_object" && options.ignoreExtraModifiedObjects)
      || (edit.kind === "delete_object" && options.ignoreExtraDeletedObjects)
      || (edit.kind === "create_link" && options.ignoreExtraLinkedObjects)
      || (edit.kind === "delete_link" && options.ignoreExtraUnlinkedObjects);
    const remaining = this.edits.filter(edit => !this.consumed.has(edit) && !ignored(edit));
    if (remaining.length) throw new Error("Expected no more Ontology edits, observed " + remaining.length);
    return this;
  }
}
const verifyOntologyEditFunction = operation => {
  const before = ontology.$getEdits();
  const result = operation();
  return result && typeof result.then === "function"
    ? result.then(value => new Verification(value, editDelta(before, ontology.$getEdits())))
    : new Verification(result, editDelta(before, ontology.$getEdits()));
};
const whenObjectSet = expression => {
  if (!expression || typeof expression.$testKey !== "string") {
    throw new Error("whenObjectSet expects an ObjectSet search or aggregation expression.");
  }
  return {
    thenReturn(value) {
      if (!(globalThis.__foundryTestObjectSetResults instanceof Map)) {
        globalThis.__foundryTestObjectSetResults = new Map();
      }
      globalThis.__foundryTestObjectSetResults.set(expression.$testKey, Array.isArray(value) ? [...value] : value);
    }
  };
};
module.exports = { verifyOntologyEditFunction, whenObjectSet };`;

function sourceResponseRuntime(): string {
  return String.raw`
const responseFrom = result => Object.freeze({
  ok: result.status >= 200 && result.status < 300,
  status: result.status,
  statusText: result.statusText || "",
  headers: Object.freeze({
    get: name => result.headers?.[String(name).toLowerCase()] ?? null,
    entries: () => Object.entries(result.headers || {})[Symbol.iterator]()
  }),
  text: async () => result.text ?? (typeof result.body === "string" ? result.body : JSON.stringify(result.body ?? "")),
  json: async () => result.body
});
const boundFetch = source => async (url, init = {}) => {
  if (typeof globalThis.__foundrySourceFetch !== "function") {
    throw new Error("Governed source HTTP broker is unavailable.");
  }
  return responseFrom(await globalThis.__foundrySourceFetch(source.sourceId, url, init));
};`;
}

function externalSystemsSources(imports?: CodeBuildSourceImports): string {
  return String.raw`"use strict";
const manifest = ${JSON.stringify(imports ?? { formatVersion: 1, sources: [] })};
${sourceResponseRuntime()}
const err = (name, message) => ({ type: "err", error: { name, message } });
const sources = {};
for (const source of manifest.sources) {
  const webhooks = {};
  for (const webhook of source.webhooks || []) {
    webhooks[webhook.apiName] = Object.freeze({
      async call(input) {
        if (!input || typeof input !== "object" || Array.isArray(input)) {
          return err("WebhookExecutionFailedToStart", "Webhook input must be an object.");
        }
        if (typeof globalThis.__foundryWebhookCall !== "function") {
          return err("WebhookExecutionFailedToStart", "Governed webhook broker is unavailable.");
        }
        try {
          return await globalThis.__foundryWebhookCall(webhook.id, input);
        } catch (error) {
          return err("WebhookExecutionFailedToStart", error instanceof Error ? error.message : String(error));
        }
      }
    });
  }
  const descriptor = Object.freeze({
    sourceId: source.sourceId,
    rid: source.rid,
    url: source.endpoint
  });
  sources[source.apiName] = Object.freeze({
    webhooks: Object.freeze(webhooks),
    getHttpsConnection: () => Object.freeze({ url: source.endpoint }),
    getSecret: name => {
      if (!(source.secretNames || []).includes(name)) throw new Error("Unknown source secret: " + name);
      throw new Error("Source secret resolution is unavailable in this Function runtime.");
    },
    fetch: boundFetch(descriptor)
  });
}
module.exports = Object.freeze(sources);`;
}

function functionsSources(imports?: CodeBuildSourceImports, aliases?: CodeBuildAliases): string {
  return String.raw`"use strict";
const manifest = ${JSON.stringify(imports ?? { formatVersion: 1, sources: [] })};
const aliases = ${JSON.stringify(aliases ?? { formatVersion: 1, custom: [], models: [], sources: [] })};
${sourceResponseRuntime()}
const getSource = async key => {
  const alias = aliases.sources.find(item => item.key === key);
  if (!alias) throw new Error("Unknown source alias: " + key);
  const imported = manifest.sources.find(item => item.rid === alias.rid);
  if (!imported) throw new Error("Source alias is not imported: " + key);
  return Object.freeze({
    sourceId: imported.sourceId,
    rid: imported.rid,
    url: imported.endpoint,
    secrets: Object.freeze({}),
    sessionCredentials: undefined
  });
};
const getHttpsConnection = source => Object.freeze({ url: source.url });
const getFetch = async source => boundFetch(source);
const getHttpAgent = async _source => {
  throw new Error("Third-party HTTP agents are unavailable; use getFetch(source).");
};
module.exports = { getSource, getHttpsConnection, getFetch, getHttpAgent };`;
}

const OSDK_LANGUAGE_MODELS = String.raw`"use strict";
module.exports = Object.freeze({
  getFoundryToken: async _client => "broker-managed",
  getOpenAiBaseUrl: _client => "foundry://language-model-broker",
  createFetch: _client => async () => {
    throw new Error("Use the generated OpenAI client with the governed language-model broker.");
  }
});`;

const OPENAI_CLIENT = String.raw`"use strict";
const call = (model, operation, request) => {
  if (typeof globalThis.__foundryModelCall !== "function") {
    throw new Error("Governed language-model broker is unavailable.");
  }
  return globalThis.__foundryModelCall(model, operation, request);
};
class OpenAI {
  constructor(_options = {}) {
    this.chat = { completions: { create: request => call(request.model, "chat.completions.create", request) } };
    this.embeddings = { create: request => call(request.model, "embeddings.create", request) };
  }
}
module.exports = OpenAI;
module.exports.default = OpenAI;
module.exports.OpenAI = OpenAI;`;

function generatedLanguageModels(aliases: CodeBuildAliases | undefined, legacy: boolean): string {
  return String.raw`"use strict";
const aliases = ${JSON.stringify(aliases?.models ?? [])};
const call = (model, operation, request) => {
  if (typeof globalThis.__foundryModelCall !== "function") {
    throw new Error("Governed language-model broker is unavailable.");
  }
  return globalThis.__foundryModelCall(model, operation, request);
};
const model = modelId => Object.freeze(${legacy ? `{
  createChatCompletion: request => call(modelId, "chat.completions.create", request),
  createChatVisionCompletion: request => call(modelId, "chat.completions.create", request),
  async createEmbeddings(request) {
    const response = await call(modelId, "embeddings.create", { model:modelId, input:request.inputs });
    return { embeddings:(response.data || []).map(item => item.embedding) };
  }
}` : `{
  async createChatCompletion(request) {
    try {
      const response = await call(modelId, "chat.completions.create", request);
      return { type:"ok", value:{ completion:response.choices?.[0]?.message?.content } };
    } catch (error) {
      return { type:"err", error:{ name:"LanguageModelExecutionFailed", message:error instanceof Error ? error.message : String(error) } };
    }
  },
  async createChatVisionCompletion(request) { return this.createChatCompletion(request); },
  async createEmbeddings(request) {
    try {
      const response = await call(modelId, "embeddings.create", { model:modelId, input:request.inputs });
      return { type:"ok", value:{ embeddings:(response.data || []).map(item => item.embedding) } };
    } catch (error) {
      return { type:"err", error:{ name:"LanguageModelExecutionFailed", message:error instanceof Error ? error.message : String(error) } };
    }
  }
}`});
module.exports = Object.freeze(Object.fromEntries(
  aliases.filter(item => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(item.key))
    .map(item => [item.key, model(item.rid)])
));`;
}

function osdkFunctions(aliases?: CodeBuildAliases): string {
  return String.raw`"use strict";
const aliasManifest = ${JSON.stringify(aliases ?? { formatVersion: 1, custom: [], models: [], sources: [] })};
const findAlias = (kind, key) => {
  if (typeof key !== "string" || !key) throw new Error("Alias key is required");
  const value = aliasManifest[kind].find(item => item.key === key);
  if (!value) throw new Error("Unknown " + kind.slice(0, -1) + " alias: " + key);
  return value;
};
const Aliases = Object.freeze({
  custom: key => findAlias("custom", key).value,
  model: key => Object.freeze({ rid: findAlias("models", key).rid }),
  source: key => Object.freeze({ rid: findAlias("sources", key).rid })
});
class Attachment {
  constructor(reference) { this.reference = reference; }
  readAsync() {
    if (typeof globalThis.__foundryBinaryRead !== "function") throw new Error("Governed attachment broker is unavailable.");
    return globalThis.__foundryBinaryRead("attachment", this.reference);
  }
}
const uploadMedia = (_client, input) => {
  if (typeof globalThis.__foundryBinaryUpload !== "function") throw new Error("Governed media broker is unavailable.");
  return globalThis.__foundryBinaryUpload("media", input.fileName, input.data);
};
const identity = (value, label) => {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object") {
    for (const key of ["$apiName", "apiName", "objectTypeId", "$objectType"]) {
      if (typeof value[key] === "string" && value[key].trim()) return value[key].trim();
    }
  }
  throw new Error(label + " identity is required");
};
const objectReference = value => {
  if (!value || typeof value !== "object") throw new Error("Ontology object reference is required");
  const objectTypeId = identity(value, "Object type");
  const objectId = [value.$primaryKey, value.objectId, value.id].find(candidate =>
    typeof candidate === "string" && candidate.trim()
  );
  if (!objectId) throw new Error("Ontology object primary key is required");
  return { objectTypeId, objectId: objectId.trim() };
};
const createEditBatch = _client => {
  const edits = [];
  const append = edit => {
    edits.push({ id: "edit-" + (edits.length + 1), ...edit });
  };
  return Object.freeze({
    create(type, properties) {
      const objectTypeId = identity(type, "Object type");
      const objectId = properties && [properties.$primaryKey, properties.objectId, properties.id].find(value =>
        typeof value === "string" && value.trim()
      );
      if (!objectId) throw new Error("Created Ontology object requires a primary key property");
      append({ kind:"create_object", objectTypeId, objectId:objectId.trim(), properties:{...properties} });
    },
    update(object, properties) {
      append({ kind:"update_object", ...objectReference(object), properties:{...properties} });
    },
    delete(object) {
      append({ kind:"delete_object", ...objectReference(object) });
    },
    createLink(linkType, source, target) {
      append({ kind:"create_link", linkTypeId:identity(linkType, "Link type"), source:objectReference(source), target:objectReference(target) });
    },
    deleteLink(linkType, source, target) {
      append({ kind:"delete_link", linkTypeId:identity(linkType, "Link type"), source:objectReference(source), target:objectReference(target) });
    },
    getEdits() {
      return edits.map(edit => structuredClone(edit));
    }
  });
};
module.exports = { Aliases, Attachment, uploadMedia, createEditBatch };`;
}

const PYTHON_FUNCTIONS_API = String.raw`from dataclasses import dataclass
from datetime import date as Date, datetime as Timestamp

class OntologyEdit(dict):
    pass

Integer = int
Double = float
String = str
Boolean = bool
Array = list

@dataclass
class Range:
    min: object = None
    max: object = None

    @classmethod
    def __class_getitem__(cls, _item):
        return cls

@dataclass
class SingleBucket:
    key: object
    value: object

    @classmethod
    def __class_getitem__(cls, _item):
        return cls

@dataclass
class NestedBucket:
    key: object
    buckets: list

    @property
    def value(self):
        return self.buckets

    @classmethod
    def __class_getitem__(cls, _item):
        return cls

@dataclass
class OneDimensionalAggregation:
    value: object

    def __init__(self, value):
        self.value = value

    @classmethod
    def __class_getitem__(cls, _item):
        return cls

    @classmethod
    def from_osdk(cls, result, *_property_names):
        return cls(result.get("value"))

@dataclass
class TwoDimensionalAggregation:
    buckets: list

    def __init__(self, buckets):
        self.buckets = list(buckets)

    @classmethod
    def __class_getitem__(cls, _item):
        return cls

    @classmethod
    def from_osdk(cls, result, *_property_names):
        return cls([
            SingleBucket(item.get("key"), item.get("metricValue"))
            for item in result.get("buckets", [])
        ])

@dataclass
class ThreeDimensionalAggregation:
    buckets: list

    def __init__(self, buckets):
        self.buckets = list(buckets)

    @classmethod
    def __class_getitem__(cls, _item):
        return cls

    @classmethod
    def from_osdk(cls, result, *_property_names):
        return cls([
            NestedBucket(item.get("key"), [
                SingleBucket(segment.get("key"), segment.get("metricValue"))
                for segment in item.get("segments", [])
            ])
            for item in result.get("buckets", [])
        ])

class Attachment:
    def __init__(self, reference=None):
        self.reference = reference
    def read(self):
        raise RuntimeError("Governed Python attachment broker is unavailable")

class Media:
    def __init__(self, reference=None):
        self.reference = reference
    def get_media_content(self):
        raise RuntimeError("Governed Python media broker is unavailable")
    def get_media_metadata(self):
        raise RuntimeError("Governed Python media broker is unavailable")

def function(target=None, *_args, **_kwargs):
    if callable(target) and not _args and not _kwargs:
        return target
    def decorate(target):
        return target
    return decorate
`;

function pythonAliases(aliases?: CodeBuildAliases): string {
  return String.raw`_ALIASES = ${JSON.stringify(aliases ?? { formatVersion: 1, custom: [], models: [], sources: [] })}

class _ResourceAlias:
    def __init__(self, rid):
        self.rid = rid

def _find(kind, key):
    if not isinstance(key, str) or not key:
        raise ValueError("Alias key is required")
    for item in _ALIASES[kind]:
        if item["key"] == key:
            return item
    raise KeyError("Unknown " + kind[:-1] + " alias: " + key)

def custom(key):
    return _find("custom", key)["value"]

def model(key):
    return _ResourceAlias(_find("models", key)["rid"])

def source(key):
    return _ResourceAlias(_find("sources", key)["rid"])
`;
}

function pythonSources(imports?: CodeBuildSourceImports, aliases?: CodeBuildAliases): string {
  return String.raw`_SOURCES = ${JSON.stringify(imports?.sources ?? [])}
_ALIASES = ${JSON.stringify(aliases?.sources ?? [])}
import builtins
import json

class _Response:
    def __init__(self, result):
        self.status_code = result.get("status", 500)
        self.headers = result.get("headers", {})
        self._body = result.get("body")
        self.text = result.get("text")
        if self.text is None:
            self.text = self._body if isinstance(self._body, str) else json.dumps(self._body)
    def json(self):
        return self._body
    def raise_for_status(self):
        if self.status_code < 200 or self.status_code >= 300:
            raise RuntimeError("Source HTTP request returned " + str(self.status_code))

class _Client:
    def __init__(self, source):
        self._source = source
    def _request(self, method, url, **kwargs):
        body = kwargs.get("json", kwargs.get("data"))
        result = builtins._foundry_broker_call("sourceHttp", {
            "sourceId": self._source["sourceId"],
            "request": {
                "url": url,
                "method": method,
                "headers": kwargs.get("headers", {}),
                "body": body,
            },
        })
        return _Response(result)
    def get(self, url, **kwargs):
        return self._request("GET", url, **kwargs)
    def post(self, url, **kwargs):
        return self._request("POST", url, **kwargs)
    def put(self, url, **kwargs):
        return self._request("PUT", url, **kwargs)
    def patch(self, url, **kwargs):
        return self._request("PATCH", url, **kwargs)
    def delete(self, url, **kwargs):
        return self._request("DELETE", url, **kwargs)

class _HttpsConnection:
    def __init__(self, source):
        self._source = source
        self.url = source["endpoint"]
    def get_client(self):
        return _Client(self._source)

class _Source:
    def __init__(self, source):
        self._source = source
        self.secrets = {}
    def get_https_connection(self):
        return _HttpsConnection(self._source)
    def get_secret(self, name):
        if name not in self._source.get("secretNames", []):
            raise KeyError(name)
        raise RuntimeError("Source secret resolution is unavailable in this Function runtime")

def get_source(key):
    alias = next((item for item in _ALIASES if item["key"] == key), None)
    if alias is None:
        raise KeyError("Unknown source alias: " + key)
    source = next((item for item in _SOURCES if item["rid"] == alias["rid"]), None)
    if source is None:
        raise KeyError("Source alias is not imported: " + key)
    return _Source(source)
`;
}

const PYTHON_LANGUAGE_MODELS = String.raw`def get_openai_base_url(preview=False):
    return "foundry://language-model-broker"

def get_foundry_token(preview=False):
    return "broker-managed"

def get_http_client(preview=False):
    raise RuntimeError("Governed Python language-model broker transport is unavailable")
`;

const PYTHON_OPENAI = String.raw`import builtins

class _Value:
    def __init__(self, value):
        if isinstance(value, dict):
            for key, item in value.items():
                setattr(self, key, _wrap(item))

def _wrap(value):
    if isinstance(value, dict):
        return _Value(value)
    if isinstance(value, list):
        return [_wrap(item) for item in value]
    return value

class _Completions:
    def create(self, **kwargs):
        model = kwargs.get("model")
        return _wrap(builtins._foundry_broker_call("model", {
            "modelId": model,
            "operation": "chat.completions.create",
            "modelRequest": kwargs,
        }))

class _Chat:
    def __init__(self):
        self.completions = _Completions()

class _Embeddings:
    def create(self, **kwargs):
        model = kwargs.get("model")
        return _wrap(builtins._foundry_broker_call("model", {
            "modelId": model,
            "operation": "embeddings.create",
            "modelRequest": kwargs,
        }))

class OpenAI:
    def __init__(self, **_kwargs):
        self.chat = _Chat()
        self.embeddings = _Embeddings()
`;

const PYTHON_ONTOLOGY_SDK = String.raw`from ._runtime import FoundryClient
`;

function pythonOntologyObjects(imports?: CodeBuildOntologyImports): string {
  const objectTypes = imports?.objectTypes ?? [];
  return String.raw`_OBJECT_TYPES = ${JSON.stringify(objectTypes)}

class _Property:
    def __init__(self, property_id):
        self.property_id = property_id
    def _term(self, operator, value):
        return {"kind": "property", "propertyId": self.property_id, "operator": operator, "value": value}
    def __eq__(self, value):
        return self._term("equals", value)
    def __ne__(self, value):
        return self._term("not_equals", value)
    def __lt__(self, value):
        return self._term("lt", value)
    def __le__(self, value):
        return self._term("lte", value)
    def __gt__(self, value):
        return self._term("gt", value)
    def __ge__(self, value):
        return self._term("gte", value)
    def exact(self):
        return {"kind": "values", "propertyId": self.property_id, "selection": "exact"}
    def top_values(self):
        return {"kind": "values", "propertyId": self.property_id, "selection": "top"}
    def by_month(self):
        return {"kind": "temporal", "propertyId": self.property_id, "valueType": "date", "unit": "month"}
    def by_months(self):
        return self.by_month()

class _ObjectTypeExpression:
    def __init__(self, properties):
        self._properties = {item["apiName"]: item["id"] for item in properties}
    def __getattr__(self, name):
        property_id = self._properties.get(name)
        if property_id is None:
            raise AttributeError(name)
        return _Property(property_id)

class _OntologyObject:
    api_name = ""
    object_type_id = ""
    object_type = _ObjectTypeExpression([])
    def __init__(self, **values):
        object_id = values.pop("object_id", values.pop("objectId", values.pop("$primaryKey", values.pop("id", None))))
        self.object_id = str(object_id) if object_id is not None else ""
        for name, value in values.items():
            setattr(self, name, value)
    @classmethod
    def from_record(cls, record):
        values = dict(record.get("properties") or {})
        values["object_id"] = record.get("objectId")
        return cls(**values)
    def __hash__(self):
        return hash((self.object_type_id, self.object_id))
    def __eq__(self, other):
        return isinstance(other, _OntologyObject) and self.object_type_id == other.object_type_id and self.object_id == other.object_id

_BY_API_NAME = {}
for _definition in _OBJECT_TYPES:
    _name = _definition["apiName"]
    _type = type(_name, (_OntologyObject,), {
        "api_name": _name,
        "object_type_id": _definition["id"],
        "object_type": _ObjectTypeExpression(_definition.get("properties") or [])
    })
    globals()[_name] = _type
    _BY_API_NAME[_name] = _type

def object_type(api_name):
    value = _BY_API_NAME.get(api_name)
    if value is None:
        raise AttributeError(api_name)
    return value

def __getattr__(name):
    return object_type(name)
`;
}

function pythonOntologyObjectSets(imports?: CodeBuildOntologyImports): string {
  const apiNames = (imports?.objectTypes ?? []).map((item) => item.apiName);
  return String.raw`class _Series(list):
    def sum(self):
        return sum(value for value in self if isinstance(value, (int, float)))

class _DataFrame:
    def __init__(self, rows):
        self._rows = rows
    def __getitem__(self, name):
        return _Series(row.get(name) for row in self._rows)

class _ObjectSet:
    def __init__(self, values=()):
        self._values = list(values)
    def __iter__(self):
        return iter(self._values)
    def __len__(self):
        return len(self._values)
    def all(self):
        return list(self._values)
    def to_dataframe(self):
        return _DataFrame([
            {name: value for name, value in vars(item).items() if not name.startswith("_") and name != "object_id"}
            for item in self._values
        ])

${apiNames.map((name) => `${name}ObjectSet = type(${JSON.stringify(`${name}ObjectSet`)}, (_ObjectSet,), {})`).join("\n")}
`;
}

const PYTHON_ONTOLOGY_RUNTIME = String.raw`from types import SimpleNamespace
import builtins
import json
import os
import urllib.error
import urllib.request

def _reference(value, object_type):
    internal = getattr(value, "_reference", None)
    if isinstance(internal, dict):
        internal_type = internal.get("objectTypeId")
        internal_id = internal.get("objectId")
        if isinstance(internal_type, str) and internal_type and isinstance(internal_id, str) and internal_id:
            return {"objectTypeId": internal_type, "objectId": internal_id}
    if isinstance(value, str) and value:
        return {"objectTypeId": object_type, "objectId": value}
    for key in ("object_id", "objectId", "id", "$primaryKey"):
        candidate = getattr(value, key, None) if not isinstance(value, dict) else value.get(key)
        if isinstance(candidate, str) and candidate:
            source_type = getattr(value, "object_type_id", None) if not isinstance(value, dict) else value.get("objectTypeId")
            return {"objectTypeId": source_type or object_type, "objectId": candidate}
    raise ValueError("Ontology object primary key is required")

class _Link:
    def __init__(self, owner, name):
        self._owner = owner
        self._name = name
    def set(self, target):
        self.clear()
        self.add(target)
    def clear(self):
        self._owner._container._remove_links(self._owner._reference, self._name)
    def add(self, target):
        self._owner._container._append("create_link", linkTypeId=self._name, source=self._owner._reference, target=_reference(target, "unknown"))
    def remove(self, target):
        self._owner._container._append("delete_link", linkTypeId=self._name, source=self._owner._reference, target=_reference(target, "unknown"))

class _Editable:
    def __init__(self, container, reference, create_edit=None, initial=None):
        object.__setattr__(self, "_container", container)
        object.__setattr__(self, "_reference", reference)
        object.__setattr__(self, "_create_edit", create_edit)
        object.__setattr__(self, "_values", dict(initial or {}))
    def __getattr__(self, name):
        if name in self._values:
            return self._values[name]
        return _Link(self, name)
    def __setattr__(self, name, value):
        if name.startswith("_"):
            object.__setattr__(self, name, value)
            return
        self._values[name] = value
        if self._create_edit is not None:
            self._create_edit["properties"][name] = value
        else:
            self._container._upsert_update(self._reference, name, value)

class _ObjectEdits:
    def __init__(self, container, object_type):
        self._container = container
        self._object_type = object_type
    def create(self, primary_key, **properties):
        reference = {"objectTypeId": self._object_type, "objectId": str(primary_key)}
        edit = self._container._append("create_object", **reference, properties=dict(properties))
        return _Editable(self._container, reference, edit, properties)
    def edit(self, value):
        reference = _reference(value, self._object_type)
        initial = value if isinstance(value, dict) else getattr(value, "__dict__", {})
        return _Editable(self._container, reference, initial=initial)
    def delete(self, value):
        self._container._append("delete_object", **_reference(value, self._object_type))

class _Objects:
    def __init__(self, container):
        self._container = container
    def __getattr__(self, object_type):
        return _ObjectEdits(self._container, object_type)

class _Edits:
    def __init__(self):
        self._edits = []
        self.objects = _Objects(self)
    def _append(self, kind, **values):
        edit = {"id": "edit-" + str(len(self._edits) + 1), "kind": kind, **values}
        self._edits.append(edit)
        return edit
    def _upsert_update(self, reference, name, value):
        existing = next((edit for edit in self._edits if edit["kind"] == "update_object" and edit["objectTypeId"] == reference["objectTypeId"] and edit["objectId"] == reference["objectId"]), None)
        if existing is None:
            existing = self._append("update_object", **reference, properties={})
        existing["properties"][name] = value
    def _remove_links(self, source, link_type):
        self._edits[:] = [edit for edit in self._edits if not (edit["kind"] == "create_link" and edit["linkTypeId"] == link_type and edit["source"] == source)]
    def get_edits(self):
        import copy
        return copy.deepcopy(self._edits)

def _platform_request(path, body):
    base_url = os.environ.get("FOUNDRY_HOSTNAME", "").rstrip("/")
    token = os.environ.get("FOUNDRY_TOKEN", "")
    if not base_url or not token:
        raise RuntimeError("FoundryClient requires invocation-scoped FOUNDRY_HOSTNAME and FOUNDRY_TOKEN")
    request = urllib.request.Request(
        base_url + path,
        data=json.dumps(body, separators=(",", ":")).encode("utf-8"),
        headers={
            "authorization": "Bearer " + token,
            "content-type": "application/json",
            "accept": "application/json"
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError("Foundry Ontology request failed: HTTP " + str(error.code) + " " + detail[:512])
    if not isinstance(payload, dict) or payload.get("ok") is not True:
        raise RuntimeError("Foundry Ontology request returned an invalid response")
    return payload

class _ObjectQuery:
    def __init__(self, definition):
        self._definition = definition
    def where(self, expression):
        from ontology_sdk.ontology.objects import object_type
        from ontology_sdk.ontology import object_sets
        broker = getattr(builtins, "_foundry_broker_call", None)
        payload = broker("objectQuery", {
            "objectTypeId": self._definition["id"],
            "request": {"filterExpression": expression, "limit": 100}
        }) if callable(broker) else _platform_request("/api/objects/query", {
            "objectTypeId": self._definition["id"],
            "filterExpression": expression,
            "limit": 100
        })
        object_class = object_type(self._definition["apiName"])
        values = [object_class.from_record(record) for record in payload.get("items", payload.get("records", []))]
        set_class = getattr(object_sets, self._definition["apiName"] + "ObjectSet")
        return set_class(values)
    def all(self):
        return self.where(None)
    def group_by(self, grouping):
        return _AggregationQuery(self._definition, grouping)

class _AggregationQuery:
    def __init__(self, definition, group_by):
        self._definition = definition
        self._group_by = group_by
        self._segment_by = None
        self._metric = None
    def group_by(self, grouping):
        if self._segment_by is not None:
            raise ValueError("Object aggregation supports at most two grouping dimensions")
        self._segment_by = grouping
        return self
    def sum(self, property_expression):
        self._metric = {
            "operation": "sum",
            "propertyId": property_expression.property_id
        }
        return self
    def compute(self):
        if self._metric is None:
            raise ValueError("Object aggregation metric is required")
        request = {
            "objectTypeId": self._definition["id"],
            "groupBy": self._group_by,
            **({"segmentBy": self._segment_by} if self._segment_by is not None else {}),
            "metric": self._metric,
            "limit": 1000
        }
        broker = getattr(builtins, "_foundry_broker_call", None)
        if callable(broker):
            return broker("objectAggregate", {
                "objectTypeId": self._definition["id"],
                "aggregation": {key: value for key, value in request.items() if key != "objectTypeId"}
            })
        return _platform_request("/api/objects/aggregate", request)

class _ReadObjects:
    def __init__(self, definitions):
        self._definitions = {item["apiName"]: item for item in definitions}
    def __getattr__(self, api_name):
        definition = self._definitions.get(api_name)
        if definition is None:
            raise AttributeError(api_name)
        return _ObjectQuery(definition)

class FoundryClient:
    def __init__(self):
        from ontology_sdk.ontology.objects import _OBJECT_TYPES
        self.ontology = SimpleNamespace(
            edits=lambda: _Edits(),
            objects=_ReadObjects(_OBJECT_TYPES)
        )
`;

export function codeBuildBuiltinPackageFiles(
  files: CodeFile[],
  ontologyImports?: CodeBuildOntologyImports,
  aliases?: CodeBuildAliases,
  sourceImports?: CodeBuildSourceImports
): CodeBuildBundleFile[] {
  const source = files.map((file) => file.content).join("\n");
  const builtins: Array<[string, string, string]> = [];
  if (source.includes("@foundry/functions-api")) {
    builtins.push(
      [
        "node_modules/@foundry/functions-api/index.js",
        "@foundry/functions-api",
        FUNCTIONS_API
      ],
      [
        "node_modules/@foundry/functions-api/index.d.ts",
        "@foundry/functions-api",
        FUNCTIONS_API_TYPES
      ]
    );
  }
  if (source.includes("@foundry/functions-utils")) {
    builtins.push([
      "node_modules/@foundry/functions-utils/index.js",
      "@foundry/functions-utils",
      FUNCTIONS_UTILS
    ]);
  }
  if (source.includes("@foundry/functions-testing-lib")) {
    builtins.push([
      "node_modules/@foundry/functions-testing-lib/index.js",
      "@foundry/functions-testing-lib",
      FUNCTIONS_TESTING_LIB
    ]);
  }
  if (source.includes("@palantir/languagemodelservice/contracts")) {
    builtins.push([
      "node_modules/@palantir/languagemodelservice/contracts.js",
      "@palantir/languagemodelservice/contracts",
      LANGUAGE_MODEL_CONTRACTS
    ]);
  }
  if (source.includes("@palantir/languagemodelservice/api")) {
    builtins.push([
      "node_modules/@palantir/languagemodelservice/api.js",
      "@palantir/languagemodelservice/api",
      LANGUAGE_MODEL_API
    ]);
  }
  if (source.includes("@foundry/external-systems/sources")) {
    builtins.push([
      "node_modules/@foundry/external-systems/sources.js",
      "@foundry/external-systems/sources",
      externalSystemsSources(sourceImports)
    ]);
  }
  if (source.includes("@palantir/functions-sources")) {
    builtins.push([
      "node_modules/@palantir/functions-sources/index.js",
      "@palantir/functions-sources",
      functionsSources(sourceImports, aliases)
    ]);
  }
  if (source.includes('"openai"') || source.includes("'openai'")) {
    builtins.push(["node_modules/openai/index.js", "openai", OPENAI_CLIENT]);
  }
  if (source.includes("@osdk/language-models")) {
    builtins.push([
      "node_modules/@osdk/language-models/index.js",
      "@osdk/language-models",
      OSDK_LANGUAGE_MODELS
    ]);
  }
  if (source.includes("@foundry/languagemodelservice/models")) {
    builtins.push([
      "node_modules/@foundry/languagemodelservice/models.js",
      "@foundry/languagemodelservice/models",
      generatedLanguageModels(aliases, false)
    ]);
  }
  if (source.includes("@foundry/models-api/language-models")) {
    builtins.push([
      "node_modules/@foundry/models-api/language-models.js",
      "@foundry/models-api/language-models",
      generatedLanguageModels(aliases, true)
    ]);
  }
  if (source.includes("@osdk/functions")) {
    builtins.push([
      "node_modules/@osdk/functions/index.js",
      "@osdk/functions",
      osdkFunctions(aliases)
    ]);
  }
  if (source.includes("@osdk/functions/experimental")) {
    builtins.push([
      "node_modules/@osdk/functions/experimental.js",
      "@osdk/functions/experimental",
      '"use strict"; class WriteableClient {} module.exports = { WriteableClient };'
    ]);
  }
  if (source.includes("functions.api") || source.includes("functions.aliases") || source.includes("functions.sources")) {
    builtins.push(
      ["functions/__init__.py", "functions", ""],
      ["functions/api.py", "functions.api", PYTHON_FUNCTIONS_API],
      ["functions/aliases.py", "functions.aliases", pythonAliases(aliases)],
      ["functions/sources.py", "functions.sources", pythonSources(sourceImports, aliases)]
    );
  }
  if (source.includes("foundry_sdk.v2.language_models")) {
    builtins.push(
      ["foundry_sdk/__init__.py", "foundry_sdk", ""],
      ["foundry_sdk/v2/__init__.py", "foundry_sdk.v2", ""],
      [
        "foundry_sdk/v2/language_models.py",
        "foundry_sdk.v2.language_models",
        PYTHON_LANGUAGE_MODELS
      ]
    );
  }
  if (/^\s*from\s+openai\s+import\s+OpenAI/m.test(source)) {
    builtins.push(["openai/__init__.py", "openai", PYTHON_OPENAI]);
  }
  if (source.includes("ontology_sdk")) {
    builtins.push(
      ["ontology_sdk/__init__.py", "ontology_sdk", PYTHON_ONTOLOGY_SDK],
      ["ontology_sdk/_runtime.py", "ontology_sdk._runtime", PYTHON_ONTOLOGY_RUNTIME],
      ["ontology_sdk/ontology/__init__.py", "ontology_sdk.ontology", ""],
      ["ontology_sdk/ontology/objects.py", "ontology_sdk.ontology.objects", pythonOntologyObjects(ontologyImports)],
      ["ontology_sdk/ontology/object_sets.py", "ontology_sdk.ontology.object_sets", pythonOntologyObjectSets(ontologyImports)]
    );
  }
  return builtins.map(([path, , content]) => ({
    path,
    language: path.endsWith(".py")
      ? "python"
      : path.endsWith(".d.ts")
        ? "binary"
        : "javascript",
    content,
    sourceSha256: createHash("sha256").update(content).digest("hex")
  }));
}
