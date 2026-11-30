import { BadRequestException } from '@nestjs/common';
import { existsSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  CACHE_ITEM_MAX_BYTES,
  CACHE_MAX_BYTES,
  MAX_IMAGE_BYTES,
  MediaService,
  mediaIdFromUrl,
} from './media.service';

const UUID = '3f2b8c1e-9a4d-4e6b-8c2a-1d5e7f9a0b3c';

function tmpFile(content: Buffer | string = 'datos') {
  const dir = mkdtempSync(join(tmpdir(), 'oziris-media-'));
  const path = join(dir, 'subida.tmp');
  writeFileSync(path, content);
  return path;
}

describe('mediaIdFromUrl', () => {
  it('reconoce /media/<uuid> y lo normaliza a minúsculas', () => {
    expect(mediaIdFromUrl(`/media/${UUID}`)).toBe(UUID);
    expect(mediaIdFromUrl(`/media/${UUID.toUpperCase()}`)).toBe(UUID);
  });
  it('rechaza todo lo demás', () => {
    expect(mediaIdFromUrl('/uploads/abc.png')).toBeNull();
    expect(mediaIdFromUrl('/media/no-es-uuid')).toBeNull();
    expect(mediaIdFromUrl(`/media/${UUID}/extra`)).toBeNull();
    expect(mediaIdFromUrl(`https://x.com/media/${UUID}`)).toBeNull();
    expect(mediaIdFromUrl(undefined)).toBeNull();
    expect(mediaIdFromUrl(null)).toBeNull();
  });
});

describe('MediaService', () => {
  let service: MediaService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      mediaFile: {
        create: jest.fn().mockResolvedValue({ id: UUID }),
        findUnique: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: { count: jest.fn().mockResolvedValue(0) },
      artist: { count: jest.fn().mockResolvedValue(0) },
      track: { count: jest.fn().mockResolvedValue(0) },
    };
    service = new MediaService(prisma);
  });

  describe('saveFromDisk', () => {
    it('guarda la imagen en la base de datos y devuelve su URL', async () => {
      const path = tmpFile(Buffer.from([1, 2, 3, 4]));
      const url = await service.saveFromDisk(
        { path, mimetype: 'image/png', size: 4 },
        'user-1',
      );
      expect(url).toBe(`/media/${UUID}`);
      const data = prisma.mediaFile.create.mock.calls[0][0].data;
      expect(data.mimeType).toBe('image/png');
      expect(data.size).toBe(4);
      expect(Buffer.from(data.data)).toEqual(Buffer.from([1, 2, 3, 4]));
      expect(data.userId).toBe('user-1');
    });

    it('borra siempre el archivo temporal del disco', async () => {
      const path = tmpFile();
      await service.saveFromDisk({ path, mimetype: 'image/jpeg', size: 5 });
      expect(existsSync(path)).toBe(false);
    });

    it('rechaza tipos que no son imagen y no toca la base de datos', async () => {
      const path = tmpFile('<html>');
      await expect(
        service.saveFromDisk({ path, mimetype: 'text/html', size: 6 }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.mediaFile.create).not.toHaveBeenCalled();
      expect(existsSync(path)).toBe(false);
    });

    it('rechaza imágenes de más de 10 MB', async () => {
      const path = tmpFile();
      await expect(
        service.saveFromDisk({
          path,
          mimetype: 'image/png',
          size: MAX_IMAGE_BYTES + 1,
        }),
      ).rejects.toThrow(/10 MB/);
      expect(prisma.mediaFile.create).not.toHaveBeenCalled();
      expect(existsSync(path)).toBe(false);
    });

    it('si la base de datos falla, igual no deja el archivo en el disco', async () => {
      prisma.mediaFile.create.mockRejectedValue(new Error('db caída'));
      const path = tmpFile();
      await expect(
        service.saveFromDisk({ path, mimetype: 'image/webp', size: 5 }),
      ).rejects.toThrow('db caída');
      expect(existsSync(path)).toBe(false);
    });
  });

  describe('get (memoria caché)', () => {
    const row = (size = 10, mimeType = 'image/png') => ({
      mimeType,
      size,
      data: Buffer.alloc(size, 7),
    });
    const id = (n: number) =>
      `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

    it('la segunda lectura sale de memoria y no consulta la base de datos', async () => {
      prisma.mediaFile.findUnique.mockResolvedValue(row());
      const a = await service.get(id(1));
      const b = await service.get(id(1));
      expect(a?.mimeType).toBe('image/png');
      expect(b).toBe(a);
      expect(prisma.mediaFile.findUnique).toHaveBeenCalledTimes(1);
    });

    it('140 pedidos simultáneos de la misma imagen hacen una sola consulta', async () => {
      prisma.mediaFile.findUnique.mockImplementation(
        () => new Promise((r) => setTimeout(() => r(row()), 20)),
      );
      const results = await Promise.all(
        Array.from({ length: 140 }, () => service.get(id(2))),
      );
      expect(results.every((r) => r?.data.length === 10)).toBe(true);
      expect(prisma.mediaFile.findUnique).toHaveBeenCalledTimes(1);
    });

    it('una imagen que no existe devuelve null y no se guarda en memoria', async () => {
      prisma.mediaFile.findUnique.mockResolvedValue(null);
      expect(await service.get(id(3))).toBeNull();
      expect(await service.get(id(3))).toBeNull();
      expect(prisma.mediaFile.findUnique).toHaveBeenCalledTimes(2);
    });

    it('si la consulta falla, el siguiente intento vuelve a probar', async () => {
      prisma.mediaFile.findUnique
        .mockRejectedValueOnce(new Error('sin conexión'))
        .mockResolvedValueOnce(row());
      await expect(service.get(id(4))).rejects.toThrow('sin conexión');
      expect((await service.get(id(4)))?.size).toBe(10);
    });

    it('las imágenes grandes no se guardan en memoria', async () => {
      prisma.mediaFile.findUnique.mockResolvedValue(
        row(CACHE_ITEM_MAX_BYTES + 1),
      );
      await service.get(id(5));
      await service.get(id(5));
      expect(prisma.mediaFile.findUnique).toHaveBeenCalledTimes(2);
    });

    it('al borrar una imagen se saca de la memoria', async () => {
      prisma.mediaFile.findUnique.mockResolvedValue(row());
      await service.get(id(6));
      await service.deleteByUrl(`/media/${id(6)}`);
      prisma.mediaFile.findUnique.mockResolvedValue(null);
      expect(await service.get(id(6))).toBeNull();
    });

    it('respeta el presupuesto de memoria: salen primero las menos usadas', async () => {
      const size = CACHE_ITEM_MAX_BYTES; // 2 MB cada una
      const fits = Math.floor(CACHE_MAX_BYTES / size);
      prisma.mediaFile.findUnique.mockImplementation(async () => row(size));
      for (let i = 0; i < fits + 2; i++) await service.get(id(100 + i));
      prisma.mediaFile.findUnique.mockClear();
      await service.get(id(100 + fits + 1)); // la mas reciente sigue en memoria
      expect(prisma.mediaFile.findUnique).not.toHaveBeenCalled();
      await service.get(id(100)); // la mas vieja ya salio
      expect(prisma.mediaFile.findUnique).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteByUrl', () => {
    it('borra solo URLs /media/<id>', async () => {
      await service.deleteByUrl(`/media/${UUID}`);
      expect(prisma.mediaFile.deleteMany).toHaveBeenCalledWith({
        where: { id: UUID },
      });
      prisma.mediaFile.deleteMany.mockClear();
      await service.deleteByUrl('/uploads/viejo.png');
      await service.deleteByUrl('https://externa.com/x.png');
      await service.deleteByUrl(undefined);
      expect(prisma.mediaFile.deleteMany).not.toHaveBeenCalled();
    });

    it('un error al limpiar no rompe la operación principal', async () => {
      prisma.mediaFile.deleteMany.mockRejectedValue(new Error('x'));
      await expect(
        service.deleteByUrl(`/media/${UUID}`),
      ).resolves.toBeUndefined();
    });
  });

  describe('deleteIfUnused', () => {
    const url = `/media/${UUID}`;

    it('la borra si nadie la usa', async () => {
      await service.deleteIfUnused(url);
      expect(prisma.mediaFile.deleteMany).toHaveBeenCalled();
    });

    it.each([
      ['un avatar', 'user'],
      ['un banner', 'artist'],
      ['la portada de un beat', 'track'],
    ])('NO la borra si la usa %s', async (_n, model) => {
      prisma[model].count.mockResolvedValue(1);
      await service.deleteIfUnused(url);
      expect(prisma.mediaFile.deleteMany).not.toHaveBeenCalled();
    });

    it('ignora URLs que no son /media', async () => {
      await service.deleteIfUnused('/uploads/a.png');
      expect(prisma.user.count).not.toHaveBeenCalled();
    });
  });
});
