import fs from 'node:fs';
import path from 'node:path';
import { env } from '../../env';
import { uuid } from '../../lib/ids';
import type { StorageProvider, StoredFile } from './provider';

/** Local disk storage. Works everywhere, and is what the live demo instance uses. */
export class LocalDiskStorage implements StorageProvider {
  readonly backend = 'local' as const;
  readonly ephemeral: boolean;
  constructor(private dir: string = env.uploadDir, ephemeral = env.storageEphemeral) {
    this.ephemeral = ephemeral;
    fs.mkdirSync(this.dir, { recursive: true });
  }
  async put(input: { buffer: Buffer; contentType: string; ext: string; prefix: string }): Promise<StoredFile> {
    const key = `${input.prefix}/${uuid()}.${input.ext}`;
    const target = path.join(this.dir, key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, input.buffer);
    return { key, url: `/uploads/${key}`, backend: this.backend, bytes: input.buffer.length, contentType: input.contentType };
  }
  async remove(key: string): Promise<void> {
    const target = path.join(this.dir, key);
    if (target.startsWith(path.resolve(this.dir)) && fs.existsSync(target)) fs.unlinkSync(target);
  }
}
