import type { AdministrationRepository } from '../data/administration.repository';
import type { IssuanceRepository } from '../issuance/types';

export const ADMINISTRATION_REPOSITORY = Symbol('ADMINISTRATION_REPOSITORY');
export const ADMINISTRATION_ISSUED_PERIODS_REPOSITORY = Symbol('ADMINISTRATION_ISSUED_PERIODS_REPOSITORY');
export type { AdministrationRepository };
export type AdministrationIssuedPeriodsRepository = Pick<IssuanceRepository, 'getPeriods'>;
