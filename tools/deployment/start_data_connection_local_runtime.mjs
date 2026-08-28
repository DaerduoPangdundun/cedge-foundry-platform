import { createServer as createTcpServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { createHash } from "node:crypto";

const REDIS_HOST = process.env.DATA_CONNECTION_REDIS_HOST ?? "127.0.0.1";
const REDIS_PORT = Number(process.env.DATA_CONNECTION_REDIS_PORT ?? "6379");
const S3_HOST = process.env.DATA_CONNECTION_S3_HOST ?? "127.0.0.1";
const S3_PORT = Number(process.env.DATA_CONNECTION_S3_PORT ?? "9000");
const S3_BUCKET = process.env.PLATFORM_S3_SOURCE_BUCKET ?? process.env.PLATFORM_S3_SOURCE_BUCKET ?? "foundry-platform-demo";
const S3_PREFIX = process.env.PLATFORM_S3_SOURCE_PREFIX ?? process.env.PLATFORM_S3_SOURCE_PREFIX ?? "foundry/source/";

const redisRecords = new Map([
  ["source:redis:machine:MC-CNC-N1-02", { type: "string", value: JSON.stringify({ machineId: "MC-CNC-N1-02", status: "degraded", healthScore: 54 }) }],
  ["source:redis:work-order:WO-260523-0042", { type: "hash", fields: { workOrderId: "WO-260523-0042", priority: "critical", status: "open" } }],
  ["source:redis:quality-alerts", { type: "list", values: ["QMS-Lot QL-260523-0021 needs inspection", "Supplier SUP-NOVA risk elevated"] }],
  ["source:redis:active-plants", { type: "set", values: ["PLANT-NORTH", "PLANT-SOUTH"] }],
  ["source:redis:telemetry-stream", { type: "stream", values: ["MC-CNC-N1-02 temperature=78.2 vibration=0.72"] }]
]);

const s3Objects = [
  {
    key: `${S3_PREFIX}plant_downtime_new.csv`,
    contentType: "text/csv",
    lastModified: new Date(Date.UTC(2024, 1, 14, 0, 28, 0)),
    body: "plant_id,line_id,downtime_minutes,reason\nPLANT-NORTH,LINE-02,42,maintenance\n".padEnd(3450, " ")
  }
].map((object, index) => ({
  ...object,
  lastModified: object.lastModified ?? new Date(Date.UTC(2026, 4, 23, 8, index, 0)),
  etag: createHash("md5").update(object.body).digest("hex")
}));

function globMatches(pattern, value) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`).test(value);
}

function parseResp(buffer, offset = 0) {
  if (offset >= buffer.length) return null;
  if (buffer[offset] !== 42) return parseInlineCommand(buffer, offset);
  const lineEnd = buffer.indexOf("\r\n", offset, "utf8");
  if (lineEnd < 0) return null;
  const count = Number(buffer.slice(offset + 1, lineEnd).toString("utf8"));
  if (!Number.isInteger(count) || count < 0) throw new Error("Invalid RESP array length.");
  let cursor = lineEnd + 2;
  const values = [];
  for (let index = 0; index < count; index += 1) {
    if (cursor >= buffer.length || buffer[cursor] !== 36) return null;
    const sizeEnd = buffer.indexOf("\r\n", cursor, "utf8");
    if (sizeEnd < 0) return null;
    const size = Number(buffer.slice(cursor + 1, sizeEnd).toString("utf8"));
    const dataStart = sizeEnd + 2;
    const dataEnd = dataStart + size;
    if (dataEnd + 2 > buffer.length) return null;
    values.push(buffer.slice(dataStart, dataEnd).toString("utf8"));
    cursor = dataEnd + 2;
  }
  return { command: values, nextOffset: cursor };
}

function parseInlineCommand(buffer, offset) {
  const lineEnd = buffer.indexOf("\r\n", offset, "utf8");
  if (lineEnd < 0) return null;
  const line = buffer.slice(offset, lineEnd).toString("utf8").trim();
  return { command: line ? line.split(/\s+/) : [], nextOffset: lineEnd + 2 };
}

function simple(value) {
  return `+${value}\r\n`;
}

function integer(value) {
  return `:${value}\r\n`;
}

function bulk(value) {
  if (value === null || value === undefined) return "$-1\r\n";
  const text = String(value);
  return `$${Buffer.byteLength(text)}\r\n${text}\r\n`;
}

function array(values) {
  return `*${values.length}\r\n${values.map((value) => Array.isArray(value) ? array(value) : bulk(value)).join("")}`;
}

function redisSize(record) {
  if (!record) return 0;
  if (record.type === "string") return Buffer.byteLength(record.value);
  if (record.type === "hash") return Object.keys(record.fields).length;
  return record.values.length;
}

function redisResponse(commandParts) {
  const [rawName, ...args] = commandParts;
  const name = String(rawName ?? "").toUpperCase();
  if (!name) return simple("OK");
  if (name === "PING") return simple(args[0] ?? "PONG");
  if (name === "QUIT") return simple("OK");
  if (name === "SELECT" || name === "CLIENT" || name === "AUTH") return simple("OK");
  if (name === "DBSIZE") return integer(redisRecords.size);
  if (name === "INFO") return bulk(`# Server\r\nredis_version:7.2.0-local-data-connection\r\n`);
  if (name === "TYPE") return simple(redisRecords.get(args[0])?.type ?? "none");
  if (name === "TTL") return integer(redisRecords.has(args[0]) ? -1 : -2);
  if (name === "STRLEN" || name === "HLEN" || name === "LLEN" || name === "SCARD" || name === "ZCARD" || name === "XLEN") {
    return integer(redisSize(redisRecords.get(args[0])));
  }
  if (name === "SCAN") {
    const matchIndex = args.findIndex((value) => String(value).toUpperCase() === "MATCH");
    const pattern = matchIndex >= 0 ? args[matchIndex + 1] ?? "*" : "*";
    const keys = [...redisRecords.keys()].filter((key) => globMatches(pattern, key));
    return array(["0", keys]);
  }
  return simple("OK");
}

function startRedisServer() {
  const server = createTcpServer((socket) => {
    let pending = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length) {
        let parsed;
        try {
          parsed = parseResp(pending);
        } catch (error) {
          socket.write(`-ERR ${error instanceof Error ? error.message : String(error)}\r\n`);
          pending = Buffer.alloc(0);
          return;
        }
        if (!parsed) return;
        pending = pending.slice(parsed.nextOffset);
        const response = redisResponse(parsed.command);
        socket.write(response);
        if (String(parsed.command[0] ?? "").toUpperCase() === "QUIT") socket.end();
      }
    });
  });
  server.listen(REDIS_PORT, REDIS_HOST, () => {
    console.log(`[data-connection-local-runtime] Redis listening on ${REDIS_HOST}:${REDIS_PORT}`);
  });
  return server;
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function objectXml(object) {
  return [
    "<Contents>",
    `<Key>${xmlEscape(object.key)}</Key>`,
    `<LastModified>${object.lastModified.toISOString()}</LastModified>`,
    `<ETag>&quot;${object.etag}&quot;</ETag>`,
    `<Size>${Buffer.byteLength(object.body)}</Size>`,
    "<StorageClass>STANDARD</StorageClass>",
    "</Contents>"
  ].join("");
}

function listBucketXml(prefix, maxKeys) {
  const objects = s3Objects.filter((object) => object.key.startsWith(prefix)).slice(0, maxKeys);
  return [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<ListBucketResult xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\">",
    `<Name>${xmlEscape(S3_BUCKET)}</Name>`,
    `<Prefix>${xmlEscape(prefix)}</Prefix>`,
    `<KeyCount>${objects.length}</KeyCount>`,
    `<MaxKeys>${maxKeys}</MaxKeys>`,
    "<IsTruncated>false</IsTruncated>",
    objects.map(objectXml).join(""),
    "</ListBucketResult>"
  ].join("");
}

function s3PathParts(requestUrl) {
  const url = new URL(requestUrl, `http://${S3_HOST}:${S3_PORT}`);
  const parts = decodeURIComponent(url.pathname).replace(/^\/+/, "").split("/");
  const bucket = parts.shift() ?? "";
  return { url, bucket, key: parts.join("/") };
}

function send(response, statusCode, body = "", headers = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  response.writeHead(statusCode, {
    "content-length": String(payload.length),
    ...headers
  });
  response.end(payload);
}

function startS3Server() {
  const server = createHttpServer((request, response) => {
    const { url, bucket, key } = s3PathParts(request.url ?? "/");
    if (bucket !== S3_BUCKET) {
      send(response, 404, "NoSuchBucket");
      return;
    }
    if (request.method === "HEAD" && !key) {
      send(response, 200);
      return;
    }
    if (request.method === "GET" && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") ?? "";
      const maxKeys = Math.max(1, Math.min(1000, Number(url.searchParams.get("max-keys") ?? "1000")));
      send(response, 200, listBucketXml(prefix, maxKeys), { "content-type": "application/xml" });
      return;
    }
    if (request.method === "GET" && key) {
      const object = s3Objects.find((candidate) => candidate.key === key);
      if (!object) {
        send(response, 404, "NoSuchKey");
        return;
      }
      const body = Buffer.from(object.body);
      const range = request.headers.range;
      if (range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(range);
        const start = match ? Number(match[1]) : 0;
        const end = match && match[2] ? Math.min(Number(match[2]), body.length - 1) : body.length - 1;
        const slice = body.subarray(start, end + 1);
        send(response, 206, slice, {
          "accept-ranges": "bytes",
          "content-range": `bytes ${start}-${end}/${body.length}`,
          "content-type": object.contentType,
          etag: `"${object.etag}"`
        });
        return;
      }
      send(response, 200, body, { "content-type": object.contentType, etag: `"${object.etag}"` });
      return;
    }
    send(response, 405, "MethodNotAllowed");
  });
  server.listen(S3_PORT, S3_HOST, () => {
    console.log(`[data-connection-local-runtime] S3 listening on http://${S3_HOST}:${S3_PORT}/${S3_BUCKET}/${S3_PREFIX}`);
  });
  return server;
}

const servers = [startRedisServer(), startS3Server()];

function stop() {
  for (const server of servers) server.close();
}

process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});
