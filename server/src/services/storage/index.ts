import { env } from '../../env';
import { LocalDiskStorage } from './local';
import { SupabaseStorage } from './supabase';
import type { StorageProvider } from './provider';

let singleton: StorageProvider | null = null;

export function getStorage(): StorageProvider {
  if (singleton) return singleton;
  const wantsSupabase = env.storageBackend === 'supabase';
  singleton = wantsSupabase && env.supabaseUrl && env.supabaseServiceRoleKey ? new SupabaseStorage() : new LocalDiskStorage();
  return singleton;
}

export function storageStatus() {
  const provider = getStorage();
  return {
    backend: provider.backend,
    ephemeral: provider.ephemeral,
    note: provider.backend === 'local'
      ? "Images are stored on this server's local disk. On a free host that disk is wiped when the instance restarts, so a logo can disappear and need re-uploading."
      : 'Images are stored in Supabase Storage and survive restarts.',
    supabaseConfigured: Boolean(env.supabaseUrl && env.supabaseServiceRoleKey),
  };
}

export type { StorageProvider, StoredFile, StorageBackend } from './provider';
