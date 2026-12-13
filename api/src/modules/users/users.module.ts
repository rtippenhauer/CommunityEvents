import { Module } from '@nestjs/common';
import { CitiesModule } from '../cities/cities.module';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { EmailModule } from '../email/email.module';
import { AppConfigModule } from '../app-config/app-config.module';
import { AuditModule } from '../audit/audit.module';
import { AvatarsModule } from '../avatars/avatars.module';

@Module({
  imports: [
    EmailModule,
    AppConfigModule,
    AuditModule,
    AvatarsModule,
    CitiesModule,
  ],
  providers: [UsersService],
  // `ProfilePhotosController` was folded into the single `UploadsController`
  // by v2-61: `profiles` is now one entry in the upload category registry,
  // with the same guard, the same `private, no-store` header and the same
  // tenant resolution as every other category -- rather than the one place in
  // the codebase that happened to get them right.
  controllers: [UsersController],
  exports: [UsersService],
})
export class UsersModule {}
