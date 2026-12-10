import {CAD_SOURCE_DISPLAY_BUFFER_BYTES} from './cadSourceDisplayBudget';
/** Internal display transport version; never a source/authority/coverage credential. */
export const CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT='cad-source-display-buffers.v2';
export const CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES=CAD_SOURCE_DISPLAY_BUFFER_BYTES;
/** Normals add position-sized storage; outline indices add at most twice the
 * triangle-index storage. This bounds transfer, not expanded source admission. */
export const CAD_SOURCE_DISPLAY_TRANSFER_BYTES=3*CAD_SOURCE_DISPLAY_BUFFER_BYTES;
