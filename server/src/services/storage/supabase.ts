import { env } from '../../env';
import { notConfigured } from '../../lib/errors';
import { uuid } from '../../lib/ids';
import type { StorageProvider, StoredFile } from './provider';

/**
 * Supabase Storage adapter. WRITTEN, NOT EXECUTED: there is no Supabase project or key in this
 * build, so nothing here has been run against a real bucket. The upload route selects this
 * adapter only when STORAGE_BACKEND=supabase and the keys are present; otherwise it stays on
 * local disk. Object keys are namespaced per prefix, and the bucket is public-read with
 * service-role writes (see db/migrations/postgres/0001_init.sql).
 */
export class SupabaseStorage implements StorageProvider {
  readonly backend = 'supabase' as const;
  readonly ephemeral = false;
  private bucket = env.supabaseStorageBucket;

  private assertConfigured() {
    if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
      throw notConfigured('Supabase Storage needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.', {
        missing: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
      });
    }
  }

  async put(input: { buffer: Buffer; contentType: string; ext: string; prefix: string }): Promise<StoredFile> {
    this.assertConfigured();
    const key = `${input.prefix}/${uuid()}.${input.ext}`;
    const res = await fetch(`${env.supabaseUrl}/storage/v1/object/${this.bucket}/${key}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.supabaseServiceRoleKey}`,
        'Content-Type': input.contentType,
        'x-upsert': 'false',
      },
      body: new Uint8Array(input.buffer),
    });
    if (!res.ok) {
      throw new Error(`Supabase Storage upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    return {
      key,
      url: `${env.supabaseUrl}/storage/v1/object/public/${this.bucket}/${key}`,
      backend: this.backend,
      bytes: input.buffer.length,
      contentType: input.contentType,
    };
  }

  async remove(key: string): Promise<void> {
    this.assertConfigured();
    await fetch(`${env.supabaseUrl}/storage/v1/object/${this.bucket}/${key}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${env.supabaseServiceRoleKey}` },
    });
  }
}
