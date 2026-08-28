from __future__ import annotations


XREF_BLOCK_FLAGS = 4 | 8


def is_external_reference(flags: int) -> bool:
    """Return true only for DXF BLOCK external-reference flags.

    Some DWG conversion paths populate ``xref_path`` for ordinary and
    anonymous blocks.  The path field alone is therefore not an XREF identity
    signal; DXF group-code 70 flags 4 (external) and 8 (overlay) are.
    """
    return bool(int(flags) & XREF_BLOCK_FLAGS)
