import {
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  IMAGE_MIME_TYPES,
  mediaIdFromUrl,
  MediaService,
} from './media.service';

/** Sirve las imagenes guardadas en la base de datos (avatar, banner, portadas). */
@ApiTags('Media')
@Controller('media')
// Una pagina del catalogo carga muchas imagenes: no deben contar para el limite de peticiones
@SkipThrottle()
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get(':id')
  @ApiOperation({ summary: 'Obtener una imagen subida' })
  @ApiParam({ name: 'id', description: 'ID de la imagen (UUID)' })
  @ApiResponse({ status: 200, description: 'La imagen.' })
  @ApiResponse({ status: 404, description: 'Imagen no encontrada.' })
  async serve(
    @Param('id') rawId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() res: Response,
  ) {
    const id = mediaIdFromUrl(`/media/${rawId}`);
    if (!id) throw new NotFoundException('Imagen no encontrada.');

    // El contenido de un id nunca cambia: el navegador puede guardarlo para siempre
    const etag = `"${id}"`;
    if (ifNoneMatch === etag) {
      res.status(304).end();
      return;
    }

    const file = await this.mediaService.get(id);
    if (!file || !IMAGE_MIME_TYPES.includes(file.mimeType)) {
      throw new NotFoundException('Imagen no encontrada.');
    }
    const body = file.data;
    res
      .set({
        'Content-Type': file.mimeType,
        'Content-Length': String(body.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: etag,
        'X-Content-Type-Options': 'nosniff',
        // Se muestra desde el dominio del frontend (otro origen)
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
      .status(200)
      .end(body);
  }
}
