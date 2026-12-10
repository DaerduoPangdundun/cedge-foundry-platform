export interface CadToolResultJsonOrder {
  version: 1;
  keyOrders: string[][];
  /** Dictionary indices in depth-first traversal order. */
  objectOrders: number[];
}

const MIN_COMPACT_JSON_BYTES = 16 * 1024;

/** Store JSONB's missing member order without storing another copy of the values. */
export function compactCadToolResultJson(
  result: unknown,
  originalJson: string,
  bytes: number
): string | CadToolResultJsonOrder {
  if (bytes < MIN_COMPACT_JSON_BYTES || JSON.stringify(result) !== originalJson) return originalJson;

  const keyOrders: string[][] = [];
  const objectOrders: number[] = [];
  const orderIds = new Map<string, number>();

  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value === null || typeof value !== "object") return;

    const object = value as Record<string, unknown>;
    const keys = Object.keys(object);
    const signature = JSON.stringify(keys);
    let order = orderIds.get(signature);
    if (order === undefined) {
      order = keyOrders.length;
      keyOrders.push(keys);
      orderIds.set(signature, order);
    }
    objectOrders.push(order);
    for (const key of keys) visit(object[key]);
  }

  visit(result);
  const compact: CadToolResultJsonOrder = { version: 1, keyOrders, objectOrders };
  return Buffer.byteLength(JSON.stringify(compact), "utf8") < bytes ? compact : originalJson;
}

export function restoreCadToolResultJsonOrder(result: unknown, order: unknown): unknown {
  const invalid = new Error("Tool result integrity: invalid CAD JSON member order");
  if (order === null || typeof order !== "object"
    || !("version" in order) || order.version !== 1
    || !("keyOrders" in order) || !Array.isArray(order.keyOrders)
    || !("objectOrders" in order) || !Array.isArray(order.objectOrders)) throw invalid;

  const { keyOrders, objectOrders } = order;
  for (const keys of keyOrders) {
    if (!Array.isArray(keys) || keys.some(key => typeof key !== "string") || new Set(keys).size !== keys.length) throw invalid;
  }

  let index = 0;
  function visit(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(visit);
    if (value === null || typeof value !== "object") return value;

    const object = value as Record<string, unknown>;
    const orderId = objectOrders[index++];
    if (!Number.isSafeInteger(orderId) || orderId < 0 || orderId >= keyOrders.length) throw invalid;
    const keys: string[] = keyOrders[orderId];
    if (keys.length !== Object.keys(object).length || keys.some(key => !Object.hasOwn(object, key))) throw invalid;
    return Object.fromEntries(keys.map(key => [key, visit(object[key])]));
  }

  const restored = visit(result);
  if (index !== objectOrders.length) throw invalid;
  return restored;
}
