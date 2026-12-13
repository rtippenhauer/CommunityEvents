import { Module } from '@nestjs/common';
import { UploadsController } from './uploads.controller';

/**
 * Serving uploaded files (`v2-61`).
 *
 * Holds no provider: the controller needs the filesystem, the registry and
 * `req.tenant`, all of which it reaches without injection. It is a module
 * rather than a controller registered on `AppModule` so that the route sits
 * with the registry and the path helpers it shares with every upload site.
 */
@Module({ controllers: [UploadsController] })
export class UploadsModule {}
