import {z} from 'zod';

export const CAD_HVAC_REVIEW_TABLE='hvac_takeoff_inventory';
export const CAD_HVAC_SNAPSHOT_MAX_BYTES=512*1024;
export const CAD_DUCT_REVIEW_KIND='cad.takeoff.duct-review.v1';
export const CAD_DUCT_REVIEW_PAGE_SIZE=20;

const sha=z.string().regex(/^[a-f0-9]{64}$/u);
const handle=z.string().regex(/^[0-9A-F]{1,16}$/u);
const dimension=z.number().int().min(1).max(99999);
const magnitude=z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/u).max(32);
const offset=z.number().int().min(0).max(800);
const declaration=z.strictObject({widthMm:dimension,heightMm:dimension,basis:z.string().trim().min(1).max(400)});

export const cadDuctReviewRequestSchema=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('list'),offset:offset.optional(),expectedSnapshotSha256:sha.optional()}),
  z.strictObject({action:z.literal('read'),expectedSnapshotSha256:sha,centerlineHandle:handle}),
  z.strictObject({action:z.literal('recalculate'),expectedSnapshotSha256:sha,centerlineHandle:handle,declaration}),
]);
export type CadDuctReviewRequest=z.infer<typeof cadDuctReviewRequestSchema>;

const segment=z.strictObject({centerlineHandle:handle,outlineHandles:z.tuple([handle,handle,handle,handle]),
  annotationHandles:z.tuple([handle,handle,handle]),widthMm:dimension,heightMm:dimension,
  lengthMeters:magnitude,areaSquareMeters:magnitude});
export type CadDuctReviewSegment=z.infer<typeof segment>;

const base={kind:z.literal(CAD_DUCT_REVIEW_KIND),sourceSha256:sha,snapshotSha256:sha,layout:z.literal('Model'),
  quantityEligible:z.literal(false)};
export const cadDuctReviewResponseSchema=z.discriminatedUnion('action',[
  z.strictObject({...base,action:z.literal('list'),offset,nextOffset:offset.nullable(),totalRows:offset,
    omittedRows:offset,rows:z.array(segment).max(CAD_DUCT_REVIEW_PAGE_SIZE)}),
  z.strictObject({...base,action:z.literal('read'),segment,evidenceText:z.string().max(600)}),
  z.strictObject({...base,action:z.literal('recalculate'),segment,declaration,areaSquareMeters:magnitude,
    deltaSquareMeters:z.string().regex(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u).max(33),
    status:z.literal('review_required')}),
]);
export type CadDuctReviewResponse=z.infer<typeof cadDuctReviewResponseSchema>;
export type CadDuctReviewPage=Extract<CadDuctReviewResponse,{action:'list'}>;
export type CadDuctReviewCalculation=Extract<CadDuctReviewResponse,{action:'recalculate'}>;
