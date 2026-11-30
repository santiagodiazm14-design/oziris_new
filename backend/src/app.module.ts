import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';

import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { TracksModule } from './tracks/tracks.module';
import { PurchasesModule } from './purchases/purchases.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { SearchModule } from './search/search.module';
import { MediaModule } from './media/media.module';
import { StorageModule } from './storage/storage.module';
import { PrismaModule } from './prisma/prisma.module';
import { MailModule } from './mail/mail.module';
import { envInt } from './common/env';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      { ttl: 60_000, limit: envInt('RATE_LIMIT_GLOBAL', 1000) },
    ]),
    AuthModule,
    UsersModule,
    TracksModule,
    PurchasesModule,
    SubscriptionsModule,
    SearchModule,
    MediaModule,
    StorageModule,
    MailModule,
    PrismaModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
