import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CitiesService } from './cities.service';
import { CommunityTimeService } from '../../common/tenant/community-time.service';
import { CreateCityDto } from './dto/create-city.dto';
import { RetireCityDto, UpdateCityDto } from './dto/update-city.dto';
import { SetCitiesFeatureDto } from './dto/set-cities-feature.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../../database/enums';
import type { users as User } from '@prisma/client';

/**
 * A community's own cities.
 *
 * `@Roles(ADMIN)` is correct here **as of v2-24** and was a cross-tenant write
 * hole before it: `cities` was global, so this guard said "an admin of
 * anywhere" over a table belonging to everyone. Rob found it on stage during
 * the v2-12 pass and it was left open deliberately, because fixing it properly
 * meant scoping the model, which is this item. Nothing below filters by tenant
 * by hand — the scoping extension does it — which is the point: the guard now
 * only has to answer "is this an admin", and "of which community" is no longer
 * a question this file can get wrong.
 */
@Controller('admin/cities')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class CitiesAdminController {
  constructor(
    private readonly citiesService: CitiesService,
    private readonly communityTime: CommunityTimeService,
  ) {}

  @Get()
  async findAll() {
    const [cities, enabled, communityTimezone] = await Promise.all([
      this.citiesService.findAllAdmin(),
      this.citiesService.isEnabled(),
      // Sent once rather than resolved per row: every city that does not
      // override inherits this, and the list has to be able to say so instead
      // of showing a blank where a zone should be (Rob, 2026-12-13).
      this.communityTime.zoneFor({ cityId: null }),
    ]);
    return { cities, enabled, communityTimezone };
  }

  @Post()
  create(@Body() dto: CreateCityDto) {
    return this.citiesService.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCityDto,
    @CurrentUser() user: User,
  ) {
    return this.citiesService.update(id, dto, user.id);
  }

  /**
   * What changing this city's zone would do to the events already scheduled in
   * it. An empty `timezone` means clearing the override back to the
   * community's, which is a change like any other.
   */
  @Get(':id/timezone-impact')
  timeZoneImpact(@Param('id', ParseIntPipe) id: number, @Query('timezone') timezone?: string) {
    return this.citiesService.timeZoneImpact(id, timezone?.trim() ? timezone.trim() : null);
  }

  /**
   * Names this city the default: where the enable backfill files everything
   * with no city, and where a new member lands.
   *
   * A POST on the city rather than a field on `PATCH :id`, because it is not a
   * property of this row alone -- it clears whichever city held it, so sending
   * it alongside a rename would make one request quietly write two cities.
   */
  @Post(':id/default')
  setDefault(@Param('id', ParseIntPipe) id: number) {
    return this.citiesService.setDefault(id);
  }

  @Post(':id/reactivate')
  reactivate(@Param('id', ParseIntPipe) id: number) {
    return this.citiesService.reactivate(id);
  }

  /**
   * What retiring this city would move, before anybody commits to it.
   *
   * A separate GET rather than a dry-run flag on the retire call, so the dialog
   * can show the counts while the admin is still choosing a destination.
   */
  @Get(':id/retirement-impact')
  retirementImpact(@Param('id', ParseIntPipe) id: number) {
    return this.citiesService.retirementImpact(id);
  }

  @Post(':id/retire')
  retire(@Param('id', ParseIntPipe) id: number, @Body() dto: RetireCityDto) {
    return this.citiesService.retire(id, dto.moveToCityId);
  }

  /**
   * The feature toggle, which lives here rather than on Admin → Site Settings
   * with the other switches, because it is the only one that rewrites data.
   */
  @Put('feature')
  setFeature(@Body() dto: SetCitiesFeatureDto, @CurrentUser() user: User) {
    return this.citiesService.setEnabled(dto.enabled, user.id);
  }
}
