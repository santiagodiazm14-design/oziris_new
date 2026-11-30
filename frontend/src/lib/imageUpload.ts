/**
 * Prepara una imagen antes de subirla: si es muy grande (por ejemplo una foto
 * de celular de 8 MB) la reduce, y si el formato no es JPG/PNG/WEBP intenta
 * convertirla. Asi la subida no falla por tamano y se guarda mas liviana.
 */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Para el atributo accept del input: en el celular el selector ofrece solo estos formatos. */
export const IMAGE_ACCEPT_ATTR = 'image/jpeg,image/png,image/webp';
/** El servidor acepta hasta 10 MB; se deja margen. */
export const MAX_UPLOAD_BYTES = 9 * 1024 * 1024;

export const FORMAT_ERROR = 'Formato de imagen no compatible. Usa una imagen JPG, PNG o WEBP.';
export const SIZE_ERROR = 'La imagen es demasiado grande. Elige una de menos de 9 MB.';

export interface PrepareOptions {
  /** Lado mas largo maximo, en pixeles. */
  maxDimension: number;
  /** Por debajo de este peso (y de maxDimension) la imagen se sube tal cual. */
  maxBytes: number;
}

export const AVATAR_OPTIONS: PrepareOptions = { maxDimension: 800, maxBytes: 1.5 * 1024 * 1024 };
export const BANNER_OPTIONS: PrepareOptions = { maxDimension: 1920, maxBytes: 2.5 * 1024 * 1024 };
export const COVER_OPTIONS: PrepareOptions = { maxDimension: 1200, maxBytes: 2 * 1024 * 1024 };

const QUALITIES = [0.85, 0.7, 0.55];

const extFor = (type: string) => (type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');

function renamed(file: File, type: string): File {
  const base = file.name.replace(/\.[^.]+$/, '') || 'imagen';
  return new File([], `${base}.${extFor(type)}`, { type });
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

export async function prepareImageForUpload(file: File, opts: PrepareOptions): Promise<File> {
  const supported = ACCEPTED_IMAGE_TYPES.includes(file.type);
  const canDecode = typeof createImageBitmap === 'function' && typeof document !== 'undefined';

  // Sin posibilidad de procesarla en el navegador: se sube como esta si el servidor la acepta
  if (!canDecode) {
    if (!supported) throw new Error(FORMAT_ERROR);
    if (file.size > MAX_UPLOAD_BYTES) throw new Error(SIZE_ERROR);
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    // El navegador no puede leerla (por ejemplo HEIC fuera de Safari)
    throw new Error(FORMAT_ERROR);
  }

  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (supported && file.size <= opts.maxBytes && longest <= opts.maxDimension) {
      return file; // ya es liviana: no se toca
    }

    const scale = Math.min(1, opts.maxDimension / longest);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (supported && file.size <= MAX_UPLOAD_BYTES) return file;
      throw new Error(FORMAT_ERROR);
    }

    // PNG (puede tener transparencia) se conserva como WEBP; el resto va a JPEG
    const wantsAlpha = file.type === 'image/png' || file.type === 'image/webp';
    const preferred = wantsAlpha ? 'image/webp' : 'image/jpeg';
    if (!wantsAlpha) {
      ctx.fillStyle = '#ffffff'; // JPEG no tiene transparencia
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    let best: Blob | null = null;
    for (const quality of QUALITIES) {
      let blob = await toBlob(canvas, preferred, quality);
      // Si el navegador no sabe crear WEBP devuelve PNG: se prueba JPEG
      if (!blob || (blob.type !== preferred && preferred === 'image/webp')) {
        blob = (await toBlob(canvas, 'image/jpeg', quality)) ?? blob;
      }
      if (!blob) continue;
      best = blob;
      if (blob.size <= opts.maxBytes) break;
    }
    if (!best) throw new Error(FORMAT_ERROR);
    if (best.size > MAX_UPLOAD_BYTES) throw new Error(SIZE_ERROR);

    const type = ACCEPTED_IMAGE_TYPES.includes(best.type) ? best.type : 'image/jpeg';
    return new File([best], renamed(file, type).name, { type });
  } finally {
    bitmap.close?.();
  }
}
