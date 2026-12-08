import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { AppError } from '../middlewares/errorHandler';

export const itemImageExtensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);
const localItemUploads = path.join(__dirname, '../../public/uploads');
export interface UploadResult {
  url: string;
  isCloud: boolean;
}

export class StorageService {
  private supabaseUrl: string | undefined;
  private supabaseKey: string | undefined;
  private avatarsBucket: string;
  private itemsBucket: string;

  constructor() {
    this.supabaseUrl = env.SUPABASE_URL?.trim();
    this.supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || env.SUPABASE_KEY?.trim();
    this.avatarsBucket = env.SUPABASE_BUCKET_AVATARS || 'avatars';
    this.itemsBucket = env.SUPABASE_BUCKET_ITEMS || 'items';
  }

  /**
   * Verifica se o Supabase Storage está habilitado
   */
  public isCloudStorageEnabled(): boolean {
    return Boolean(this.supabaseUrl && this.supabaseKey);
  }

  /**
   * Upload de foto de perfil (Avatar)
   */
  public async uploadAvatar(file: Express.Multer.File): Promise<string> {
    if (!this.isCloudStorageEnabled() && env.NODE_ENV !== 'production') {
      return `uploads/avatars/${file.filename}`;
    }

    try {
      if (!this.isCloudStorageEnabled()) {
        throw new AppError('O armazenamento de fotos de perfil não está configurado.', 503);
      }
      return await this.uploadToSupabase(file, this.avatarsBucket, `avatars/${file.filename}`);
    } catch (err) {
      if (err instanceof AppError) throw err;
      console.error('[StorageService] Erro ao enviar avatar para o Supabase Storage:', err);
      throw new AppError('Não foi possível salvar a foto de perfil. Tente novamente.', 502);
    } finally {
      if (file.path) await fs.promises.unlink(file.path).catch(() => {});
    }
  }

  /**
   * Upload de imagem de item de inventário
   */
  public async uploadItemImage(file: Express.Multer.File): Promise<string> {
    const extension = itemImageExtensions.get(file.mimetype);
    if (!extension || !file.size) throw new AppError('Envie uma imagem JPEG, PNG, WebP ou GIF com conteúdo.', 415);
    const filename = `image-${randomUUID()}${extension}`;

    if (!this.isCloudStorageEnabled()) {
      if (env.NODE_ENV === 'production') {
        throw new AppError('O armazenamento de fotos dos itens não está configurado.', 503);
      }
      await fs.promises.writeFile(path.join(localItemUploads, filename), file.buffer, { flag: 'wx' });
      return `uploads/${filename}`;
    }

    const key = `items/${filename}`;
    const publicUrl = this.itemPublicPrefix() + filename;
    try {
      await this.uploadToSupabase(file, this.itemsBucket, key);
      const response = await fetch(publicUrl, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(10_000) });
      if (!response.ok) {
        throw new AppError('A foto enviada está indisponível para acesso público. Confira a configuração do bucket de itens.', 502);
      }
      return publicUrl;
    } catch (error) {
      await this.removeItemImage(publicUrl);
      if (error instanceof AppError) throw error;
      console.error('[StorageService] Falha no armazenamento de imagem do item:', error);
      throw new AppError('Não foi possível enviar a foto ao armazenamento. Tente novamente.', 502);
    }
  }

  private itemPublicPrefix() {
    return `${this.supabaseUrl!.replace(/\/+$/, '')}/storage/v1/object/public/${encodeURIComponent(this.itemsBucket)}/items/`;
  }

  public async removeItemImage(image: string): Promise<void> {
    const prefix = this.isCloudStorageEnabled() ? this.itemPublicPrefix() : 'uploads/';
    if (!image.startsWith(prefix)) return;
    const filename = image.slice(prefix.length);
    if (!/^image-[a-f0-9-]{36}\.(jpg|png|webp|gif)$/.test(filename)) return;
    try {
      if (!this.isCloudStorageEnabled()) {
        await fs.promises.rm(path.join(localItemUploads, filename), { force: true });
        return;
      }
      const base = this.supabaseUrl!.replace(/\/+$/, '');
      const response = await fetch(`${base}/storage/v1/object/${encodeURIComponent(this.itemsBucket)}/items/${filename}`, {
        method: 'DELETE', headers: this.storageHeaders(), redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      console.error('[StorageService] Falha ao remover imagem de item sem vínculo:', filename, error);
    }
  }

  private storageHeaders(): Record<string, string> {
    const key = this.supabaseKey!;
    return { apikey: key, ...(!key.startsWith('sb_') && { Authorization: `Bearer ${key}` }) };
  }

  /**
   * Envia arquivo binário para o Supabase Storage REST API
   */
  private async uploadToSupabase(
    file: Express.Multer.File,
    bucket: string,
    storagePath: string
  ): Promise<string> {
    const fileBuffer = file.buffer || (file.path ? fs.readFileSync(file.path) : null);
    if (!fileBuffer) {
      throw new Error('Conteúdo do arquivo não disponível para upload.');
    }

    const cleanBaseUrl = this.supabaseUrl!.replace(/\/+$/, '');
    const uploadUrl = `${cleanBaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${storagePath}`;

    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        ...this.storageHeaders(),
        'Content-Type': file.mimetype || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: fileBuffer,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Falha no upload do Supabase Storage (${response.status}): ${errorText}`);
    }

    // Retorna a URL pública direta
    return `${cleanBaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${storagePath}`;
  }
}

export const storageService = new StorageService();
