import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from './users.service';
import { PrismaService } from '../prisma/prisma.service';
import { ConflictException, NotFoundException } from '@nestjs/common';

describe('UsersService', () => {
  let service: UsersService;
  let prismaService: any;

  beforeEach(async () => {
    prismaService = {
      user: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn().mockResolvedValue(10),
      },
      track: {
        count: jest.fn().mockResolvedValue(25),
      },
      purchase: {
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 5 },
          _sum: { amount: 1500.456 },
        }),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(5),
      },
      favorite: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
      },
      artist: {
        create: jest.fn(),
        upsert: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prismaService },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('findAll', () => {
    it('debe retornar usuarios sanitizados sin exponer el hash de contraseña', async () => {
      const mockDbUsers = [
        {
          id: 'u-1',
          name: 'Santiago',
          email: 'santiago@mail.com',
          password: 'hashed-secret-password',
          role: 'ADMIN',
          isActive: true,
          artist: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      prismaService.user.findMany.mockResolvedValue(mockDbUsers);

      const users = await service.findAll();
      expect(users).toHaveLength(1);
      expect((users[0] as any).password).toBeUndefined();
      expect(users[0].email).toBe('santiago@mail.com');
    });
  });

  describe('updateProfile: banner', () => {
    const artist = {
      id: 'a1',
      userId: 'u1',
      artisticName: 'DJ',
      bannerUrl: null,
    };

    it('guarda el banner de un PRODUCER', async () => {
      prismaService.user.update.mockResolvedValue({
        id: 'u1',
        role: 'PRODUCER',
        name: 'N',
        email: 'e',
        password: 'x',
        artist: null,
      });
      prismaService.artist.upsert.mockResolvedValue({
        ...artist,
        bannerUrl: '/media/x',
      });
      const res = await service.updateProfile('u1', { bannerUrl: '/media/x' });
      expect(prismaService.artist.upsert).toHaveBeenCalled();
      expect(res.artist?.bannerUrl).toBe('/media/x');
    });

    it('también lo guarda si el usuario no es PRODUCER pero ya tiene ficha de artista', async () => {
      prismaService.user.update.mockResolvedValue({
        id: 'u1',
        role: 'USER',
        name: 'N',
        email: 'e',
        password: 'x',
        artist,
      });
      prismaService.artist.upsert.mockResolvedValue({
        ...artist,
        bannerUrl: '/media/x',
      });
      const res = await service.updateProfile('u1', { bannerUrl: '/media/x' });
      expect(prismaService.artist.upsert).toHaveBeenCalled();
      expect(res.artist?.bannerUrl).toBe('/media/x');
    });

    it('un usuario sin ficha de artista no crea una al subir un banner', async () => {
      prismaService.user.update.mockResolvedValue({
        id: 'u1',
        role: 'USER',
        name: 'N',
        email: 'e',
        password: 'x',
        artist: null,
      });
      await service.updateProfile('u1', { bannerUrl: '/media/x' });
      expect(prismaService.artist.upsert).not.toHaveBeenCalled();
    });
  });

  describe('findById', () => {
    it('debe retornar el usuario sanitizado si existe', async () => {
      const mockUser = {
        id: 'u-100',
        name: 'Laura',
        email: 'laura@mail.com',
        password: 'super-secret-hash',
        role: 'USER',
        isActive: true,
        artist: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      prismaService.user.findUnique.mockResolvedValue(mockUser);

      const user = await service.findById('u-100');
      expect(user.id).toBe('u-100');
      expect(user.name).toBe('Laura');
      expect((user as any).password).toBeUndefined();
    });

    it('debe arrojar NotFoundException si el usuario no existe', async () => {
      prismaService.user.findUnique.mockResolvedValue(null);

      await expect(service.findById('non-existent-user-uuid')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('createUser', () => {
    it('debe crear un usuario nuevo con contraseña encriptada', async () => {
      prismaService.user.create.mockImplementation(({ data }: any) => {
        return Promise.resolve({
          id: 'uuid-1',
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
          artist: null,
        });
      });

      const newUser = await service.createUser({
        name: 'Juan Perez',
        email: 'juan@mail.com',
        password: 'plainPassword123',
        role: 'USER',
      });

      expect(newUser.id).toBe('uuid-1');
      expect(newUser.email).toBe('juan@mail.com');
      expect((newUser as any).password).toBeUndefined();
      expect(prismaService.user.create).toHaveBeenCalled();
    });

    it('debe arrojar ConflictException si el email ya se encuentra registrado', async () => {
      // La restricción UNIQUE de PostgreSQL responde con P2002
      prismaService.user.create.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.createUser({
          name: 'Juan Perez',
          email: 'juan@mail.com',
          password: 'plainPassword123',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('getAdminStats', () => {
    it('debe compilar las estadísticas globales del sistema', async () => {
      const stats = await service.getAdminStats();
      expect(stats).toHaveProperty('totalUsers');
      expect(stats).toHaveProperty('totalTracks');
      expect(stats).toHaveProperty('totalRevenue');
      expect(stats.totalSales).toBe(5);
      expect(stats.totalRevenue).toBe(1500.46);
      expect(prismaService.purchase.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'COMPLETED' } }),
      );
    });
  });

  describe('getPublicArtist', () => {
    it('devuelve datos públicos sin correo ni contraseña', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 'u1',
        name: 'Juan',
        email: 'privado@mail.com',
        password: 'hash',
        role: 'PRODUCER',
        isActive: true,
        artistName: 'JB',
        createdAt: new Date('2026-01-01'),
        artist: { artisticName: 'JB Beats', genre: 'Trap', verified: true },
      });
      prismaService.track = {
        ...prismaService.track,
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 3 },
          _sum: { playsCount: 40 },
        }),
      };
      const res: any = await service.getPublicArtist('u1');
      expect(res.artistName).toBe('JB Beats');
      expect(res.verified).toBe(true);
      expect(res.tracksCount).toBe(3);
      expect(res.totalPlays).toBe(40);
      expect(res.email).toBeUndefined();
      expect(res.password).toBeUndefined();
    });

    it('lanza NotFound si el usuario no es PRODUCER', async () => {
      prismaService.user.findUnique.mockResolvedValue({
        id: 'u2',
        role: 'USER',
        isActive: true,
      });
      await expect(service.getPublicArtist('u2')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
