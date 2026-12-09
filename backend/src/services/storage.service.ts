import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';

export const itemImageExtensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);
export const avatarImageTypes = ['image/jpeg', 'image/png', 'image/webp'];
export const storedPhotoPath = '/uploads/photos';

type PhotoKind = 'avatar' | 'item';
type PhotoOwner = { userId: string } | { itemId: string };
type PreparedPhoto =
  | { backend: 'supabase'; url: string; objectUrl: string }
  | { backend: 'database'; url: string; id: string; contentType: string; contents: Uint8Array<ArrayBuffer> };

export class StorageService {
  private readonly baseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  private readonly serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || env.SUPABASE_KEY?.trim();

  public async preparePhoto(file: Express.Multer.File, kind: PhotoKind): Promise<PreparedPhoto> {
    const extension = itemImageExtensions.get(file.mimetype);
    if (!extension || (kind === 'avatar' && !avatarImageTypes.includes(file.mimetype)) || !file.buffer.length) {
      throw new AppError('Envie uma imagem de formato aceito com conteúdo.', 415);
    }

    const id = randomUUID();
    if (this.baseUrl && this.serviceKey) {
      const bucket = kind === 'avatar' ? env.SUPABASE_BUCKET_AVATARS : env.SUPABASE_BUCKET_ITEMS;
      const folder = kind === 'avatar' ? 'avatars' : 'items';
      const objectPath = `${encodeURIComponent(bucket)}/${folder}/${kind === 'avatar' ? 'avatar' : 'image'}-${id}${extension}`;
      const objectUrl = `${this.baseUrl}/storage/v1/object/${objectPath}`;
      const url = `${this.baseUrl}/storage/v1/object/public/${objectPath}`;
      const photo = { backend: 'supabase', url, objectUrl } as const;
      try {
        const upload = await fetch(objectUrl, {
          method: 'POST',
          headers: { ...this.storageHeaders(), 'Content-Type': file.mimetype },
          body: file.buffer,
          redirect: 'error',
          signal: AbortSignal.timeout(6_000),
        });
        if (!upload.ok) throw new Error(`upload HTTP ${upload.status}`);

        const visibility = await fetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(4_000) });
        if (!visibility.ok) throw new Error(`leitura pública HTTP ${visibility.status}`);
        return photo;
      } catch (error) {
        console.warn('[StorageService] Usando o banco para salvar a foto:', kind, error instanceof Error ? error.message : 'falha no Storage');
        await this.discardPhoto(photo);
      }
    }

    return {
      backend: 'database', url: `${storedPhotoPath}/${id}`, id,
      contentType: file.mimetype, contents: new Uint8Array(file.buffer),
    };
  }

  public async persistPhoto(tx: Prisma.TransactionClient, photo: PreparedPhoto, owner: PhotoOwner): Promise<void> {
    await tx.storedPhoto.deleteMany({ where: owner });
    if (photo.backend === 'database') {
      await tx.storedPhoto.create({
        data: { ...owner, id: photo.id, contentType: photo.contentType, contents: photo.contents },
      });
    }
  }

  public async discardPhoto(photo: PreparedPhoto): Promise<void> {
    if (photo.backend !== 'supabase') return;
    try {
      const response = await fetch(photo.objectUrl, {
        method: 'DELETE', headers: this.storageHeaders(), redirect: 'error', signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      console.error('[StorageService] Falha ao remover uma foto sem vínculo:', error instanceof Error ? error.message : 'falha no Storage');
    }
  }

  private storageHeaders(): Record<string, string> {
    const key = this.serviceKey!;
    return { apikey: key, ...(!key.startsWith('sb_') && { Authorization: `Bearer ${key}` }) };
  }
}

export const storageService = new StorageService();
