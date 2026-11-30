import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AVATAR_OPTIONS,
  COVER_OPTIONS,
  FORMAT_ERROR,
  IMAGE_ACCEPT_ATTR,
  MAX_UPLOAD_BYTES,
  SIZE_ERROR,
  prepareImageForUpload,
} from './imageUpload';

const MB = 1024 * 1024;
const fileOf = (size: number, type: string, name = 'foto.jpg') =>
  new File([new Uint8Array(size)], name, { type });

/** Simula createImageBitmap y el canvas, que jsdom no trae. */
function fakeBrowser(opts: { width: number; height: number; blobs?: Array<{ size: number; type: string } | null> }) {
  const close = vi.fn();
  const bitmap = { width: opts.width, height: opts.height, close };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));

  const calls: { w: number; h: number; types: string[]; drawn?: number[] } = { w: 0, h: 0, types: [] };
  const queue = [...(opts.blobs ?? [])];
  const ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn((_b: unknown, _x: number, _y: number, w: number, h: number) => (calls.drawn = [w, h])) };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void, type: string) => {
      calls.w = canvas.width;
      calls.h = canvas.height;
      calls.types.push(type);
      const next = queue.length ? queue.shift() : { size: 1000, type };
      cb(next ? new Blob([new Uint8Array(next.size)], { type: next.type }) : null);
    },
  };
  vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
  return { close, calls, ctx };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('constantes', () => {
  it('el selector solo ofrece los formatos que acepta el servidor', () => {
    expect(IMAGE_ACCEPT_ATTR).toBe('image/jpeg,image/png,image/webp');
  });
  it('el límite de subida deja margen bajo los 10 MB del servidor', () => {
    expect(MAX_UPLOAD_BYTES).toBeLessThan(10 * MB);
  });
});

describe('prepareImageForUpload sin soporte de imágenes en el navegador', () => {
  it('sube tal cual una imagen compatible', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    const f = fileOf(3 * MB, 'image/jpeg');
    expect(await prepareImageForUpload(f, AVATAR_OPTIONS)).toBe(f);
  });
  it('rechaza un formato no compatible con un mensaje claro', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    await expect(prepareImageForUpload(fileOf(1000, 'image/heic', 'a.heic'), AVATAR_OPTIONS)).rejects.toThrow(FORMAT_ERROR);
  });
  it('rechaza lo que pasa del límite si no puede reducirla', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    await expect(prepareImageForUpload(fileOf(MAX_UPLOAD_BYTES + 1, 'image/png'), COVER_OPTIONS)).rejects.toThrow(SIZE_ERROR);
  });
});

describe('prepareImageForUpload con soporte de imágenes', () => {
  it('una imagen pequeña y liviana se sube sin tocarla', async () => {
    const { close } = fakeBrowser({ width: 600, height: 600 });
    const f = fileOf(200_000, 'image/png', 'logo.png');
    expect(await prepareImageForUpload(f, AVATAR_OPTIONS)).toBe(f);
    expect(close).toHaveBeenCalled();
  });

  it('una foto grande de celular se reduce manteniendo la proporción', async () => {
    const { calls, ctx } = fakeBrowser({ width: 4000, height: 3000, blobs: [{ size: 400_000, type: 'image/jpeg' }] });
    const f = fileOf(8 * MB, 'image/jpeg', 'IMG_2031.jpg');
    const out = await prepareImageForUpload(f, AVATAR_OPTIONS); // máx. 800 px
    expect(out).not.toBe(f);
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('IMG_2031.jpg');
    expect(out.size).toBe(400_000);
    expect([calls.w, calls.h]).toEqual([800, 600]);
    expect(ctx.drawImage).toHaveBeenCalled();
    expect(ctx.fillRect).toHaveBeenCalled(); // fondo blanco para JPEG
  });

  it('una imagen liviana pero enorme en píxeles también se reduce', async () => {
    const { calls } = fakeBrowser({ width: 6000, height: 2000, blobs: [{ size: 200_000, type: 'image/jpeg' }] });
    await prepareImageForUpload(fileOf(900_000, 'image/jpeg'), AVATAR_OPTIONS);
    expect([calls.w, calls.h]).toEqual([800, 267]);
  });

  it('un PNG pesado se convierte a WEBP para conservar la transparencia', async () => {
    const { calls } = fakeBrowser({ width: 3000, height: 3000, blobs: [{ size: 300_000, type: 'image/webp' }] });
    const out = await prepareImageForUpload(fileOf(6 * MB, 'image/png', 'logo.png'), COVER_OPTIONS);
    expect(calls.types[0]).toBe('image/webp');
    expect(out.type).toBe('image/webp');
    expect(out.name).toBe('logo.webp');
  });

  it('si el navegador no sabe hacer WEBP, usa JPEG', async () => {
    const { calls } = fakeBrowser({
      width: 3000,
      height: 3000,
      blobs: [{ size: 5000, type: 'image/png' }, { size: 250_000, type: 'image/jpeg' }],
    });
    const out = await prepareImageForUpload(fileOf(6 * MB, 'image/png'), COVER_OPTIONS);
    expect(calls.types).toEqual(['image/webp', 'image/jpeg']);
    expect(out.type).toBe('image/jpeg');
  });

  it('baja la calidad hasta que quepa en el peso objetivo', async () => {
    const { calls } = fakeBrowser({
      width: 5000,
      height: 5000,
      blobs: [{ size: 3 * MB, type: 'image/jpeg' }, { size: 2.5 * MB, type: 'image/jpeg' }, { size: 1 * MB, type: 'image/jpeg' }],
    });
    const out = await prepareImageForUpload(fileOf(9 * MB, 'image/jpeg'), COVER_OPTIONS); // objetivo 2 MB
    expect(calls.types.length).toBe(3);
    expect(out.size).toBe(1 * MB);
  });

  it('convierte formatos que el servidor no acepta (por ejemplo GIF) a JPEG', async () => {
    fakeBrowser({ width: 500, height: 500, blobs: [{ size: 50_000, type: 'image/jpeg' }] });
    const out = await prepareImageForUpload(fileOf(100_000, 'image/gif', 'baile.gif'), AVATAR_OPTIONS);
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('baile.jpg');
  });

  it('si el navegador no puede leer la imagen (HEIC), avisa con un mensaje claro', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('no decodable')));
    await expect(prepareImageForUpload(fileOf(1000, 'image/heic', 'a.heic'), AVATAR_OPTIONS)).rejects.toThrow(FORMAT_ERROR);
  });

  it('si aun reducida sigue siendo demasiado grande, lo dice', async () => {
    fakeBrowser({ width: 9000, height: 9000, blobs: Array(3).fill({ size: MAX_UPLOAD_BYTES + 1, type: 'image/jpeg' }) });
    await expect(prepareImageForUpload(fileOf(20 * MB, 'image/jpeg'), COVER_OPTIONS)).rejects.toThrow(SIZE_ERROR);
  });
});
