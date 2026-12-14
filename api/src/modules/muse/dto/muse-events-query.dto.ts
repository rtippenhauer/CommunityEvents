import { Type } from 'class-transformer';
import { IsDefined, IsInt, IsOptional, Matches, Min } from 'class-validator';

export class MuseEventsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cityId?: number;

  /**
   * `YYYY-MM-DD`. **Required as of `v2-97`** -- there is no default window.
   *
   * It was optional and fell back to the community's today, which is a calendar
   * day computed here from a zone the caller never saw. That default had
   * already gone wrong once: computed in UTC, it started tomorrow's window from
   * 19:00 Eastern, so tonight's dinner was simply absent from the list Muse
   * works off. A window the integration states is one it can reason about; a
   * window it inherits moves underneath it silently.
   *
   * A plain date and never a timestamp: accepting an ISO instant would make
   * "events from the 7th" mean different days depending on the caller's
   * timezone. The same trap `v2-11` found when write endpoints returned ISO
   * where reads returned date strings.
   */
  @IsDefined({ message: 'fromDate is required (YYYY-MM-DD)' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fromDate must be YYYY-MM-DD' })
  fromDate!: string;
}
