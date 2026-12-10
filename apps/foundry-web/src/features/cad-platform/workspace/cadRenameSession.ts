/** A document owner captures this capability when editing begins. */
export interface CadRenameSession {
  readonly id: string;
  readonly initialText: string;
  /** Temporary busy state does not revoke an otherwise valid session. */
  isCurrent(): boolean;
  commit(text: string): boolean;
  release?(): void;
}

export type CadBeginRename = (id: string) => CadRenameSession | null;
