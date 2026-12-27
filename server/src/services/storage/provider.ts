export type StorageBackend = 'local' | 'supabase';

export interface StoredFile {
  key: string;
  url: string;
  backend: StorageBackend;
  bytes: number;
  contentType: string;
}

export interface StorageProvider {
  readonly backend: StorageBackend;
  /** True when the filesystem is wiped on restart (free hosts with an ephemeral disk). */
  readonly ephemeral: boolean;
  put(input: { buffer: Buffer; contentType: string; ext: string; prefix: string }): Promise<StoredFile>;
  remove(key: string): Promise<void>;
}
