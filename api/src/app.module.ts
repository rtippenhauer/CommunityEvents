import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PrismaModule } from './database/prisma/prisma.module';
import { TenantModule } from './common/tenant/tenant.module';
import { TenantSecretsModule } from './modules/tenant-secrets/tenant-secrets.module';
import { TenantMiddleware } from './common/tenant/tenant.middleware';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerAuditGuard } from './common/guards/throttler-audit.guard';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthModule } from './modules/health/health.module';
import { CitiesModule } from './modules/cities/cities.module';
import { InvitesModule } from './modules/invites/invites.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { UploadsModule } from './common/uploads/uploads.module';
import { AuditModule } from './modules/audit/audit.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { LocationsModule } from './modules/locations/locations.module';
import { EventsModule } from './modules/events/events.module';
import { AdminModule } from './modules/admin/admin.module';
import { SystemModule } from './modules/system/system.module';
import { StatsModule } from './modules/stats/stats.module';
import { DemoModule } from './modules/demo/demo.module';
import { EmailModule } from './modules/email/email.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { SystemReportsModule } from './modules/system-reports/system-reports.module';
import { ReleasesModule } from './modules/releases/releases.module';
import { AnnouncementsModule } from './modules/announcements/announcements.module';
import { EventCommentsModule } from './modules/event-comments/event-comments.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { ReportsModule } from './modules/reports/reports.module';
import { CalendarModule } from './modules/calendar/calendar.module';
import { CommunityModule } from './modules/community/community.module';
import { MerchModule } from './modules/merch/merch.module';
import { AppConfigModule } from './modules/app-config/app-config.module';
import { AvatarsModule } from './modules/avatars/avatars.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { MuseModule } from './modules/muse/muse.module';
import { FacebookModule } from './modules/facebook/facebook.module';
import { FacebookHeadcountModule } from './modules/facebook/facebook-headcount.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['/app/appdata/.env', '.env'],
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 60 }]),
    ScheduleModule.forRoot(),
    // Prisma is the only data-access layer. TypeOrmModule.forRootAsync used
    // to sit here; it is gone along with the entities and the packages.
    PrismaModule,
    TenantModule,
    TenantSecretsModule,
    HealthModule,
    CitiesModule,
    InvitesModule,
    AuthModule,
    UsersModule,
    // Serves every uploaded file, tenant-scoped (v2-61). Replaces the seven
    // `useStaticAssets` mounts that used to sit in `main.ts`.
    UploadsModule,
    AuditModule,
    NotificationsModule,
    LocationsModule,
    EventsModule,
    AdminModule,
    SystemModule,
    StatsModule,
    DemoModule,
    EmailModule,
    FeedbackModule,
    SystemReportsModule,
    ReleasesModule,
    AnnouncementsModule,
    EventCommentsModule,
    TasksModule,
    ReportsModule,
    CalendarModule,
    CommunityModule,
    MerchModule,
    AppConfigModule,
    AvatarsModule,
    IntegrationsModule,
    FacebookHeadcountModule,
    FacebookModule,
    MuseModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerAuditGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Every route, including the ones that do not exist: an unrecognized host
    // must not be able to tell a real path from a fake one, and REQ-TENANT-01.2
    // puts resolution ahead of route handling rather than beside it. The health
    // endpoint is exempted inside the middleware, not here — see UNSCOPED_PATHS.
    //
    // '{*splat}' is Express 5 / path-to-regexp v8 syntax; the older '*' throws
    // at boot on this Nest version rather than matching everything.
    consumer.apply(TenantMiddleware).forRoutes('{*splat}');
  }
}
