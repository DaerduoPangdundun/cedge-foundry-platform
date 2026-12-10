import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ParquetReader } from '@shanghaikid/parquetjs';
import { z } from 'zod';
import { CAD_SOURCE_COPY_EVIDENCE_MAX_BYTES, CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE, type CadSourceCopyEvidenceSelection } from '#shared/agents';
import { CAD_QUANTITY_PARQUET_MEDIA_TYPE, type CadQuantityResultMediaType } from './cad_quantity_export_contract.js';
import { CAD_COMPLETE_QUANTITY_FIELDS } from './cad_quantity_export_store.js';

const handle = z.string().regex(/^[0-9a-f]{1,32}$/iu);
export const cadSourceCopyEvidenceSelectionSchema = z.strictObject({
  handles: z.array(handle).max(20000),
  members: z.array(z.tuple([z.string().regex(/^cad-entity:[a-f0-9]{32}$/u), handle])).max(20000),
});

async function* jsonlRows(chunks: AsyncIterable<Buffer>) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let parts: Buffer[] = [], size = 0;
  for await (const chunk of chunks) {
    let offset = 0;
    while (offset < chunk.length) {
      const newline = chunk.indexOf(10, offset);
      const part = chunk.subarray(offset, newline < 0 ? chunk.length : newline);
      size += part.length;
      if (size > 32 * 1024 * 1024) throw Error('CAD evidence row exceeds its byte budget');
      parts.push(part);
      if (newline < 0) break;
      yield JSON.parse(decoder.decode(Buffer.concat(parts, size))) as unknown;
      parts = [];
      size = 0;
      offset = newline + 1;
    }
  }
  if (size) throw Error('CAD evidence row is missing its final newline');
}

/** Project the already verified ledger into rows for just the requested drawing entities. */
export async function projectCadSourceCopyEvidence(
  chunks: AsyncIterable<Buffer>, mediaType: CadQuantityResultMediaType,
  selection: CadSourceCopyEvidenceSelection, signal: AbortSignal,
) {
  const handles = new Set(selection.handles.map(value => value.toUpperCase()));
  const key = (root: string, member: string) => root + '/' + member.toUpperCase();
  const members = new Set(selection.members.map(([root, member]) => key(root, member)));
  const ids = new Set<string>(), parts: Buffer[] = [], hash = createHash('sha256');
  let sizeBytes = 0;
  function include(row: unknown) {
    signal.throwIfAborted();
    if (!Array.isArray(row) || row.length !== CAD_COMPLETE_QUANTITY_FIELDS.length || !row.every(cell => typeof cell === 'string'))
      throw Error('CAD evidence row schema changed');
    const [id, , , root, entityHandle] = row as string[];
    if (ids.size >= 1000000) throw Error('CAD evidence row count exceeds its budget');
    if (!id || ids.has(id)) throw Error('CAD evidence quantity identity is ambiguous');
    ids.add(id);
    // Keep all rows for these identities, including conflicting scopes and provenance.
    if (!entityHandle || !(root === '' ? handles.has(entityHandle.toUpperCase()) : members.has(key(root!, entityHandle)))) return;
    const bytes = Buffer.from(JSON.stringify(row) + '\n');
    sizeBytes += bytes.length;
    if (sizeBytes > CAD_SOURCE_COPY_EVIDENCE_MAX_BYTES) throw Error('CAD evidence exceeds its byte budget');
    hash.update(bytes);
    parts.push(bytes);
  }
  if (mediaType === CAD_QUANTITY_PARQUET_MEDIA_TYPE) {
    const directory = await mkdtemp(join(tmpdir(), 'cad-source-copy-'));
    const path = join(directory, 'evidence.parquet');
    try {
      await pipeline(chunks, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal });
      const reader = await ParquetReader.openFile(path);
      try {
        const cursor = reader.getCursor();
        for (let row = await cursor.next(); row; row = await cursor.next()) {
          const cells = row as Record<string, unknown>;
          include(CAD_COMPLETE_QUANTITY_FIELDS.map(field => cells[field]));
        }
      } finally {
        await reader.close();
      }
    } finally {
      await rm(path, { force: true });
      await rmdir(directory);
    }
  } else {
    for await (const row of jsonlRows(chunks)) include(row);
  }
  signal.throwIfAborted();
  return { parts, artifact: { sha256: hash.digest('hex'), sizeBytes, mediaType: CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE } };
}
