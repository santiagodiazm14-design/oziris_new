import {
  Controller,
  Get,
  Post,
  Delete,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  Request,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiConsumes,
  ApiBody,
  ApiParam,
  ApiQuery,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  diskStorageWithPrefix,
  trackFileFilter,
  isSafeMediaUrl,
  MB,
} from '../common/upload.utils';
import { unlink } from 'fs';
import { basename, join } from 'path';
import { TracksService } from './tracks.service';
import { MediaService } from '../media/media.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Track, UpdateTrackDto } from './dto';
import { Throttle } from '@nestjs/throttler';

@ApiTags('Tracks')
@Controller('tracks')
export class TracksController {
  constructor(
    private readonly tracksService: TracksService,
    private readonly mediaService: MediaService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Listar y filtrar beats',
    description: 'Devuelve todos los beats con soporte de filtros opcionales.',
  })
  @ApiQuery({
    name: 'genre',
    required: false,
    example: 'Trap',
    description: 'Filtrar por género',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    example: 'dark',
    description: 'Búsqueda por texto (título, descripción, tags)',
  })
  @ApiQuery({
    name: 'tag',
    required: false,
    example: 'melodic',
    description: 'Filtrar por tag',
  })
  @ApiQuery({
    name: 'maxPrice',
    required: false,
    example: 50,
    description: 'Precio máximo en COP',
  })
  @ApiQuery({
    name: 'category',
    required: false,
    example: 'beats',
    description: 'Filtrar por categoría',
  })
  @ApiQuery({
    name: 'producerId',
    required: false,
    description: 'Filtrar por ID del productor',
  })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['price_asc', 'price_desc', 'newest', 'popular'],
    description: 'Criterio de ordenamiento',
  })
  @ApiResponse({ status: 200, description: 'Lista de tracks.' })
  async findAll(
    @Query('genre') genre?: string,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('category') category?: string,
    @Query('sort') sort?: string,
    @Query('producerId') producerId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ): Promise<Track[]> {
    return this.tracksService.findAll({
      genre,
      search,
      tag,
      maxPrice: maxPrice ? parseFloat(maxPrice) : undefined,
      limit: limit ? parseInt(limit, 10) || undefined : undefined,
      offset: offset ? parseInt(offset, 10) || undefined : undefined,
      category,
      sort,
      producerId,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtener un beat por ID' })
  @ApiParam({ name: 'id', description: 'ID del track' })
  @ApiResponse({ status: 200, description: 'Datos del track.' })
  @ApiResponse({ status: 404, description: 'Track no encontrado.' })
  async findOne(@Param('id') id: string): Promise<Track> {
    return this.tracksService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PRODUCER', 'ADMIN')
  @ApiBearerAuth('JWT-Auth')
  @ApiOperation({
    summary: 'Subir un nuevo beat',
    description:
      'Requiere autenticación JWT. Enviar como `multipart/form-data` con los archivos de audio y portada.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['title', 'price'],
      properties: {
        title: {
          type: 'string',
          example: 'Dark Night Trap',
          description: 'Título del beat',
        },
        description: {
          type: 'string',
          example: 'Beat oscuro con 808s',
          description: 'Descripción',
        },
        price: {
          type: 'number',
          example: 29900,
          description: 'Precio en pesos colombianos (COP)',
        },
        genre: {
          type: 'string',
          example: 'Trap',
          description: 'Género musical',
        },
        bpm: { type: 'integer', example: 140, description: 'Beats por minuto' },
        key: { type: 'string', example: 'Am', description: 'Tonalidad' },
        tags: {
          type: 'string',
          example: 'dark,808,melodic',
          description: 'Tags separados por coma',
        },
        audio: {
          type: 'string',
          format: 'binary',
          description: 'Archivo de audio (MP3/WAV)',
        },
        cover: {
          type: 'string',
          format: 'binary',
          description: 'Imagen de portada (JPG/PNG)',
        },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Beat creado exitosamente.' })
  @ApiResponse({ status: 401, description: 'No autenticado.' })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'audio', maxCount: 1 },
        { name: 'audioFile', maxCount: 1 },
        { name: 'cover', maxCount: 1 },
        { name: 'coverImage', maxCount: 1 },
      ],
      {
        storage: diskStorageWithPrefix(),
        fileFilter: trackFileFilter,
        limits: { fileSize: 100 * MB, files: 4 },
      },
    ),
  )
  async create(
    @Request() req: any,
    @Body() body: any,
    @UploadedFiles()
    files: {
      audio?: any[];
      audioFile?: any[];
      cover?: any[];
      coverImage?: any[];
    },
  ): Promise<Track> {
    const uploadedAudio = files?.audioFile?.[0] || files?.audio?.[0];
    const uploadedCover = files?.coverImage?.[0] || files?.cover?.[0];

    const allFiles = [
      ...(files?.audio ?? []),
      ...(files?.audioFile ?? []),
      ...(files?.cover ?? []),
      ...(files?.coverImage ?? []),
    ];
    const discardUploads = () =>
      allFiles.forEach((f) => unlink(f.path, () => undefined));

    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 150) {
      discardUploads();
      throw new BadRequestException(
        'El título es obligatorio (máx. 150 caracteres).',
      );
    }
    const parsedPrice =
      body?.price !== undefined && body?.price !== ''
        ? Number(body.price)
        : 29900;
    if (
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > 10000000
    ) {
      discardUploads();
      throw new BadRequestException('El precio no es válido.');
    }

    // Las URLs enviadas por el cliente solo se aceptan si son http(s) o
    // rutas de /uploads (evita rutas arbitrarias del servidor / esquemas raros).
    const bodyAudioUrl = isSafeMediaUrl(body?.audioUrl) ? body.audioUrl : '';
    const bodyCoverUrl = isSafeMediaUrl(body?.coverUrl) ? body.coverUrl : '';
    if (!uploadedAudio && !bodyAudioUrl) {
      discardUploads();
      throw new BadRequestException(
        'Debes adjuntar un archivo de audio (MP3/WAV) o una URL válida.',
      );
    }
    const audioUrl = uploadedAudio
      ? `/uploads/${uploadedAudio.filename}`
      : bodyAudioUrl;
    // La portada se guarda en la base de datos (el disco del servidor no es permanente)
    let coverUrl = bodyCoverUrl;
    if (uploadedCover) {
      try {
        coverUrl = await this.mediaService.saveFromDisk(
          uploadedCover,
          req.user.id,
        );
      } catch (e) {
        discardUploads();
        throw e;
      }
    }

    const tagsArray =
      typeof body?.tags === 'string'
        ? body.tags
            .split(',')
            .map((t: string) => t.trim().slice(0, 30))
            .filter(Boolean)
            .slice(0, 20)
        : Array.isArray(body?.tags)
          ? body.tags
              .filter((t: unknown) => typeof t === 'string')
              .map((t: string) => t.trim().slice(0, 30))
              .slice(0, 20)
          : [];

    // ID del productor tomado SIEMPRE del usuario autenticado via JWT
    const producerId = req.user.id;

    try {
      return await this.tracksService.create({
        title,
        description:
          typeof body?.description === 'string'
            ? body.description.slice(0, 2000)
            : undefined,
        price: parsedPrice,
        genre:
          typeof body?.genre === 'string' ? body.genre.slice(0, 60) : undefined,
        bpm: Math.min(Math.max(parseInt(body?.bpm, 10) || 120, 20), 400),
        key: typeof body?.key === 'string' ? body.key.slice(0, 20) : undefined,
        tags: tagsArray,
        audioUrl,
        fullAudioUrl: audioUrl,
        coverUrl,
        producerId,
      });
    } catch (e) {
      // No se creo el beat: no deben quedar la portada ni el audio sueltos
      if (uploadedCover) await this.mediaService.deleteByUrl(coverUrl);
      discardUploads();
      throw e;
    }
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-Auth')
  @ApiOperation({ summary: 'Editar un beat (dueño o ADMIN)' })
  @ApiParam({ name: 'id', description: 'ID del track a editar' })
  @ApiResponse({ status: 200, description: 'Beat actualizado.' })
  @ApiResponse({
    status: 403,
    description: 'Solo el dueño del beat o un ADMIN pueden editarlo.',
  })
  async update(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: UpdateTrackDto,
  ): Promise<Track> {
    const track = await this.tracksService.findOne(id);
    if (req.user.role !== 'ADMIN' && track.producerId !== req.user.id) {
      throw new ForbiddenException('No puedes editar un beat que no es tuyo.');
    }
    return this.tracksService.update(id, body);
  }

  @Post(':id/play')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Registrar una reproducción del beat' })
  @ApiParam({ name: 'id', description: 'ID del track reproducido' })
  async registerPlay(@Param('id') id: string): Promise<{ playsCount: number }> {
    return this.tracksService.registerPlay(id);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-Auth')
  @ApiOperation({ summary: 'Eliminar un beat por ID' })
  @ApiParam({ name: 'id', description: 'ID del track a eliminar' })
  @ApiResponse({ status: 200, description: 'Beat eliminado.' })
  @ApiResponse({ status: 404, description: 'Beat no encontrado.' })
  @ApiResponse({
    status: 403,
    description: 'Solo el dueño del beat o un ADMIN pueden eliminarlo.',
  })
  async remove(
    @Request() req: any,
    @Param('id') id: string,
  ): Promise<{ success: boolean }> {
    const track = await this.tracksService.findOne(id);
    if (req.user.role !== 'ADMIN' && track.producerId !== req.user.id) {
      throw new ForbiddenException(
        'No puedes eliminar un beat que no es tuyo.',
      );
    }
    const result = await this.tracksService.remove(id);
    // Borra del disco los archivos locales del beat (evita archivos huérfanos)
    for (const url of [track.audioUrl, track.fullAudioUrl, track.coverUrl]) {
      if (typeof url === 'string' && /^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) {
        unlink(join(process.cwd(), 'uploads', basename(url)), () => undefined);
      }
    }
    return result;
  }
}
