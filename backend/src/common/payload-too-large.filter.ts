import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';

export const FILE_TOO_LARGE_MESSAGE =
  'El archivo es demasiado grande. Las imágenes admiten hasta 10 MB y los audios hasta 100 MB.';

/**
 * Multer responde "File too large" (en ingles) cuando un archivo supera el
 * limite. Se traduce y se deja claro cual es el maximo.
 */
@Catch(PayloadTooLargeException)
export class PayloadTooLargeFilter implements ExceptionFilter<PayloadTooLargeException> {
  catch(exception: PayloadTooLargeException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const original = exception.getResponse();
    const raw: unknown =
      typeof original === 'string'
        ? original
        : (original as { message?: unknown }).message;
    const text =
      typeof raw === 'string'
        ? raw
        : Array.isArray(raw)
          ? raw.filter((m) => typeof m === 'string').join(' ')
          : '';
    const isFileSize = /file too large/i.test(text);
    res.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      error: 'Payload Too Large',
      message: isFileSize ? FILE_TOO_LARGE_MESSAGE : text,
    });
  }
}
