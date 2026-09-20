import { z } from 'zod';

import { roleCodeSchema } from './me';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(/^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/);
const decimalSchema = z.string().regex(/^\d+(?:\.\d+)?$/);
const administrationMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const administrationRequestSchema = z.object({
  month: administrationMonthSchema.optional(),
});
export type AdministrationRequest = z.infer<typeof administrationRequestSchema>;

export const administrationEntitySchema = z.object({
  entityId: z.string().uuid(),
  code: z.string().min(1),
  name: z.string().min(1),
  entityType: z.string().min(1),
  validFrom: dateSchema,
  validTo: dateSchema.nullable(),
});

export const administrationHierarchyEdgeSchema = z.object({
  childEntityId: z.string().uuid(),
  childCode: z.string().min(1),
  childName: z.string().min(1),
  parentEntityId: z.string().uuid(),
  parentCode: z.string().min(1),
  parentName: z.string().min(1),
  ownershipPct: decimalSchema,
  method: z.string().min(1),
});

export const administrationHierarchyVersionSchema = z.object({
  hvId: z.string().uuid(),
  code: z.string().min(1),
  status: z.string().min(1),
  validFrom: dateSchema,
  validTo: dateSchema.nullable(),
  edges: z.array(administrationHierarchyEdgeSchema),
});

export const administrationUserSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string().nullable(),
  entityId: z.string().uuid(),
  entityCode: z.string().min(1),
  entityName: z.string().min(1),
  roleCode: roleCodeSchema,
  isActive: z.boolean(),
});

export const administrationPeriodSchema = z.object({
  periodId: z.string().uuid(),
  grain: z.string().min(1),
  code: z.string().min(1),
  startDate: dateSchema,
  endDate: dateSchema,
  fiscalYear: z.number().int(),
  parentPeriodId: z.string().uuid().nullable(),
  isClosed: z.boolean(),
});

export const administrationCalendarDaySchema = z.object({
  calDate: dateSchema,
  isWorkingDay: z.boolean(),
  dayType: z.string().min(1),
  officeOpen: timeSchema.nullable(),
  officeClose: timeSchema.nullable(),
});

// Nothing in the SPA can name a scenario today; the issue-a-period screen
// needs one (BRIEF-U2). `kind` is the scenario's type ('PLAN', ...), never a
// display label.
export const administrationScenarioSchema = z.object({
  scenarioId: z.string().uuid(),
  code: z.string().min(1),
  kind: z.string().min(1),
});

export const administrationResponseSchema = z.object({
  entities: z.array(administrationEntitySchema),
  hierarchyVersions: z.array(administrationHierarchyVersionSchema),
  users: z.array(administrationUserSchema),
  periods: z.array(administrationPeriodSchema),
  workingCalendar: z.array(administrationCalendarDaySchema),
  scenarios: z.array(administrationScenarioSchema),
});

export type AdministrationEntity = z.infer<typeof administrationEntitySchema>;
export type AdministrationHierarchyEdge = z.infer<typeof administrationHierarchyEdgeSchema>;
export type AdministrationHierarchyVersion = z.infer<typeof administrationHierarchyVersionSchema>;
export type AdministrationUser = z.infer<typeof administrationUserSchema>;
export type AdministrationPeriod = z.infer<typeof administrationPeriodSchema>;
export type AdministrationCalendarDay = z.infer<typeof administrationCalendarDaySchema>;
export type AdministrationScenario = z.infer<typeof administrationScenarioSchema>;
export type AdministrationResponse = z.infer<typeof administrationResponseSchema>;
