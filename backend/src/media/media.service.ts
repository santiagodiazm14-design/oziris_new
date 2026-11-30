import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { readFile, unlink } from 'fs/promises';
import { PrismaService } from '../prisma/prisma.service';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Memoria para las imagenes mas pedidas: evita ir a la base de datos en cada carga. */
export const CACHE_MAX_BYTES = 32 * 1024 * 1024;
/** Las imagenes mas grandes que esto no se guardan en memoria. */
export const CACHE_ITEM_MAX_BYTES = 2 * 1024 * 1024;

export interface MediaPayload {
  mimeType: string;
  data: Buffer;
  size: number;
}

const MEDIA_URL_RE =
  /^\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Id de un archivo si la URL es del tipo /media/<uuid>; si no, null. */
export function mediaIdFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const m = MEDIA_URL_RE.exec(url);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Guarda las imagenes subidas (avatar, banner, portadas) en la base de datos.
 * El disco del servidor en Render se borra en cada despliegue; la base de
 * datos no, y ademas queda incluida en los respaldos.
 */
@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  /** Imagenes recientes en memoria (el orden de insercion sirve de LRU). */
  private readonly cache = new Map<string, MediaPayload>();
  private cacheBytes = 0;
  /** Consultas en curso: pedidos simultaneos de la misma imagen comparten una sola. */
  private readonly inflight = new Map<string, Promise<MediaPayload | null>>();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Toma una imagen que multer ya dejo en disco, la guarda en la base de datos
   * y borra el archivo temporal. Devuelve la URL publica (/media/<id>).
   */
  async saveFromDisk(
    file: { path: string; mimetype: string; size?: number },
    userId?: string,
  ): Promise<string> {
    try {
      if (!IMAGE_MIME_TYPES.includes(file.mimetype)) {
        throw new BadRequestException(
          'Solo se permiten imágenes JPG, PNG o WEBP.',
        );
      }
      if ((file.size ?? 0) > MAX_IMAGE_BYTES) {
        throw new BadRequestException(
          'La imagen es demasiado grande (máximo 10 MB).',
        );
      }
      const data = await readFile(file.path);
      if (data.length > MAX_IMAGE_BYTES) {
        throw new BadRequestException(
          'La imagen es demasiado grande (máximo 10 MB).',
        );
      }
      const row = await this.prisma.mediaFile.create({
        data: {
          mimeType: file.mimetype,
          size: data.length,
          data,
          userId: userId ?? null,
        },
        select: { id: true },
      });
      return `/media/${row.id}`;
    } finally {
      // El archivo temporal nunca debe quedarse en el disco
      await unlink(file.path).catch(() => undefined);
    }
  }

  /** Devuelve el tipo y los bytes de una imagen, o null si no existe. */
  async get(id: string): Promise<MediaPayload | null> {
    const hit = this.cache.get(id);
    if (hit) {
      // Se marca como la mas reciente
      this.cache.delete(id);
      this.cache.set(id, hit);
      return hit;
    }
    let pending = this.inflight.get(id);
    if (!pending) {
      pending = this.load(id).finally(() => this.inflight.delete(id));
      this.inflight.set(id, pending);
    }
    return pending;
  }

  private async load(id: string): Promise<MediaPayload | null> {
    const row = await this.prisma.mediaFile.findUnique({
      where: { id },
      select: { mimeType: true, data: true, size: true },
    });
    if (!row) return null; // lo que no existe no se guarda en memoria
    const value: MediaPayload = {
      mimeType: row.mimeType,
      data: Buffer.from(row.data),
      size: row.size,
    };
    this.remember(id, value);
    return value;
  }

  private remember(id: string, value: MediaPayload) {
    if (value.size > CACHE_ITEM_MAX_BYTES) return;
    this.cache.set(id, value);
    this.cacheBytes += value.size;
    // Si se pasa del presupuesto, salen primero las menos usadas
    for (const [oldId, old] of this.cache) {
      if (this.cacheBytes <= CACHE_MAX_BYTES) break;
      this.cache.delete(oldId);
      this.cacheBytes -= old.size;
    }
  }

  private forget(id: string) {
    const old = this.cache.get(id);
    if (old) {
      this.cache.delete(id);
      this.cacheBytes -= old.size;
    }
  }

  /**
   * Borra la imagen solo si ningun usuario, banner o beat sigue usando esa URL
   * (un beat sin portada propia usa el avatar del productor).
   */
  async deleteIfUnused(url: unknown): Promise<void> {
    const id = mediaIdFromUrl(url);
    if (!id) return;
    try {
      const u = url as string;
      const [users, artists, tracks] = await Promise.all([
        this.prisma.user.count({ where: { avatarUrl: u } }),
        this.prisma.artist.count({ where: { bannerUrl: u } }),
        this.prisma.track.count({ where: { coverUrl: u } }),
      ]);
      if (users + artists + tracks === 0) {
        await this.prisma.mediaFile.deleteMany({ where: { id } });
        this.forget(id);
      }
    } catch (e) {
      this.logger.warn(
        `No se pudo revisar/borrar la imagen ${id}: ${(e as Error).message}`,
      );
    }
  }

  /** Borra la imagen a la que apunta la URL (solo si es /media/<id>). */
  async deleteByUrl(url: unknown): Promise<void> {
    const id = mediaIdFromUrl(url);
    if (!id) return;
    try {
      await this.prisma.mediaFile.deleteMany({ where: { id } });
      this.forget(id);
    } catch (e) {
      // Limpiar es "lo mejor posible": nunca debe romper la operacion principal
      this.logger.warn(
        `No se pudo borrar la imagen ${id}: ${(e as Error).message}`,
      );
    }
  }
}
