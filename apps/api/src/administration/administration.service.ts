import { Inject, Injectable } from '@nestjs/common';
import { administrationResponseSchema, type AdministrationResponse } from '@tide/shared';

import { RequestContextProvider } from '../http/request-context';
import { AdministrationError } from './administration.errors';
import {
  ADMINISTRATION_ISSUED_PERIODS_REPOSITORY,
  ADMINISTRATION_REPOSITORY,
  type AdministrationIssuedPeriodsRepository,
  type AdministrationRepository,
} from './administration.tokens';

const MONTH_CODE = /^\d{4}-(0[1-9]|1[0-2])$/;

@Injectable()
export class AdministrationService {
  constructor(
    @Inject(RequestContextProvider)
    private readonly requestContext: RequestContextProvider,
    @Inject(ADMINISTRATION_REPOSITORY)
    private readonly repository: AdministrationRepository,
    @Inject(ADMINISTRATION_ISSUED_PERIODS_REPOSITORY)
    private readonly issuedPeriodsRepository: AdministrationIssuedPeriodsRepository,
  ) {}

  async getAdministration(month?: string): Promise<AdministrationResponse> {
    const context = this.requestContext.get();
    if (context.roleCode !== 'PARENT_APPROVER') {
      throw new AdministrationError(
        'UNAUTHORISED',
        'Only the parent approver can read administration data.',
      );
    }
    const result = await this.repository.getAdministration(context.tenantId);
    const calendarMonth = month ?? await this.defaultCalendarMonth(context, result);
    return administrationResponseSchema.parse({
      ...result,
      workingCalendar: calendarMonth === null
        ? result.workingCalendar
        : result.workingCalendar.filter((day) => day.calDate.startsWith(`${calendarMonth}-`)),
    });
  }

  private async defaultCalendarMonth(
    context: ReturnType<RequestContextProvider['get']>,
    result: AdministrationResponse,
  ): Promise<string | null> {
    const issued = await this.issuedPeriodsRepository.getPeriods({
      tenantId: context.tenantId,
      actorEntityId: context.actor.entityId,
      roleCode: context.roleCode,
    });
    const issuedMonth = issued.periods.find((period) => MONTH_CODE.test(period.code))?.code;
    if (issuedMonth) return issuedMonth;

    const firstCalendarMonth = result.workingCalendar[0]?.calDate.slice(0, 7);
    if (firstCalendarMonth && MONTH_CODE.test(firstCalendarMonth)) return firstCalendarMonth;
    return result.periods.find((period) => period.grain === 'MONTH' && MONTH_CODE.test(period.code))?.code ?? null;
  }
}
