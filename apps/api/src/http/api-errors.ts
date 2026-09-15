import { HttpException, HttpStatus, Logger } from '@nestjs/common';

import { AdministrationError } from '../administration/administration.errors';
import { AuthorizationError } from '../authorization/authorization';
import { BindingError } from '../binding/binding.errors';
import { ExportError } from '../export/export.errors';
import { IssuanceError } from '../issuance/issuance.errors';
import { MeError } from '../me/me.errors';
import { ObjectiveResultError } from '../data/objective-result.repository';
import { DraftPatchError } from '../submission/draft.errors';
import { SubmissionCommitError } from '../submission/commit.service';
import { RequestContextError } from './request-context';

interface ErrorDefinition {
  readonly status: HttpStatus;
  readonly messageKey: string;
}

const COMMIT_ERROR_DEFINITIONS: Readonly<Record<SubmissionCommitError['code'], ErrorDefinition>> = {
  NOT_FOUND: { status: HttpStatus.NOT_FOUND, messageKey: 'submission.error.notFound' },
  UNAUTHORISED: { status: HttpStatus.FORBIDDEN, messageKey: 'submission.error.unauthorised' },
  ILLEGAL_TRANSITION: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.illegalTransition' },
  CONFLICT: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.conflict' },
  SNAPSHOT_MISSING: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.snapshotMissing' },
  MATERIALISE_FAILED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.materialiseFailed' },
  VALUE_INVALID: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.valueInvalid' },
  CURRENCY_UNRESOLVED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.currencyUnresolved' },
  ADJUSTMENT_REASON_MISSING: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.adjustmentReasonMissing' },
  ADJUSTMENT_REASON_STALE: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.adjustmentReasonStale' },
  COMMENT_REQUIRED: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.commentRequired' },
  MIN_CASH_COMMENT_REQUIRED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.minCashCommentRequired' },
  MEMBER_VALUE_UNKNOWN: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.memberValueUnknown' },
  REGISTRATION_ROW_INCOMPLETE: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.registrationRowIncomplete' },
  OBJECTIVE_CODE_DUPLICATE: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.objectiveCodeDuplicate' },
  OBJECTIVE_CODE_MALFORMED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.objectiveCodeMalformed' },
  OBJECTIVE_REGISTER_KEY_CONFLICT: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.objectiveRegisterKeyConflict' },
  OBJECTIVE_REGISTER_REVISION_UNSUPPORTED: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.objectiveRegisterRevisionUnsupported' },
  QUEUE_UNAVAILABLE: { status: HttpStatus.SERVICE_UNAVAILABLE, messageKey: 'submission.error.queueUnavailable' },
  SUBMIT_CONTENDED: { status: HttpStatus.SERVICE_UNAVAILABLE, messageKey: 'submission.error.submitContended' },
  SUBMIT_ALREADY_CLAIMED: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.submitAlreadyClaimed' },
  WORKER_LOST: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.workerLost' },
  CONSOLIDATION_NOT_READY: { status: HttpStatus.CONFLICT, messageKey: 'submission.error.consolidationNotReady' },
};

const BINDING_ERROR_DEFINITIONS: Readonly<Record<BindingError['code'], ErrorDefinition>> = {
  TEMPLATE_VERSION_NOT_FOUND: { status: HttpStatus.NOT_FOUND, messageKey: 'binding.error.templateVersionNotFound' },
  TEMPLATE_VERSION_NOT_DRAFT: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateVersionNotDraft' },
  TEMPLATE_SOURCE_NOT_PUBLISHED: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateSourceNotPublished' },
  TEMPLATE_DRAFT_EXISTS: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateDraftExists' },
  TEMPLATE_VERSION_CONFLICT: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateVersionConflict' },
  TEMPLATE_CODE_EXISTS: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateCodeExists' },
  // 409, not 422: nothing is wrong with the request. The template has simply
  // not been published yet, and publishing it makes the same request succeed.
  TEMPLATE_NOT_PUBLISHED: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateNotPublished' },
};

const EXPORT_ERROR_DEFINITIONS: Readonly<Record<ExportError['code'], ErrorDefinition>> = {
  NOT_FOUND: { status: HttpStatus.NOT_FOUND, messageKey: 'export.error.notFound' },
  QUEUE_UNAVAILABLE: { status: HttpStatus.SERVICE_UNAVAILABLE, messageKey: 'api.error.queueUnavailable' },
  NOT_READY: { status: HttpStatus.CONFLICT, messageKey: 'export.error.notReady' },
  FILE_NOT_FOUND: { status: HttpStatus.NOT_FOUND, messageKey: 'export.error.fileNotFound' },
  FILE_EXPIRED: { status: HttpStatus.GONE, messageKey: 'export.error.fileExpired' },
  FILE_STORE_UNAVAILABLE: { status: HttpStatus.SERVICE_UNAVAILABLE, messageKey: 'export.error.fileStoreUnavailable' },
  SNAPSHOT_MISSING: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'export.error.snapshotMissing' },
  MATERIALISE_FAILED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'export.error.materialiseFailed' },
  GENERATION_FAILED: { status: HttpStatus.INTERNAL_SERVER_ERROR, messageKey: 'export.error.failed' },
  CURRENCY_UNRESOLVED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'export.error.currencyUnresolved' },
  FORMAT_UNSUPPORTED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'export.error.formatUnsupported' },
};

const ISSUANCE_ERROR_DEFINITIONS: Readonly<Record<IssuanceError['code'], ErrorDefinition>> = {
  TEMPLATE_VERSION_NOT_FOUND: { status: HttpStatus.NOT_FOUND, messageKey: 'binding.error.templateVersionNotFound' },
  TEMPLATE_NOT_PUBLISHED: { status: HttpStatus.CONFLICT, messageKey: 'binding.error.templateNotPublished' },
  ISSUANCE_NOT_FOUND: { status: HttpStatus.NOT_FOUND, messageKey: 'submission.error.notFound' },
  ISSUANCE_TARGET_INVALID: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.issuanceTargetInvalid' },
  ISSUANCE_SCOPE_MISMATCH: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.issuanceScopeMismatch' },
  CALENDAR_UNAVAILABLE: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.calendarUnavailable' },
  // 422, not 400: the request is well-formed, the org data behind it is not.
  CONSOLIDATION_METHOD_UNSUPPORTED: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'submission.error.consolidationMethodUnsupported' },
};

const OBJECTIVE_RESULT_ERROR_DEFINITIONS: Readonly<Record<ObjectiveResultError['code'], ErrorDefinition>> = {
  OBJECTIVE_RESULT_PERIOD_INVALID: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'objectiveResult.error.periodInvalid' },
  OBJECTIVE_REGISTER_NOT_APPROVED: { status: HttpStatus.CONFLICT, messageKey: 'objectiveResult.error.registerNotApproved' },
  OBJECTIVE_REGISTER_EMPTY: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'objectiveResult.error.registerEmpty' },
  OBJECTIVE_RESULT_SOURCE_INVALID: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'objectiveResult.error.sourceInvalid' },
  OBJECTIVE_RESULT_ROW_COUNT_MISMATCH: { status: HttpStatus.UNPROCESSABLE_ENTITY, messageKey: 'objectiveResult.error.rowCountMismatch' },
  OBJECTIVE_RESULT_SCOPE_CONFLICT: { status: HttpStatus.CONFLICT, messageKey: 'objectiveResult.error.scopeConflict' },
};

function body(code: string, messageKey: string, params: Readonly<Record<string, unknown>> = {}) {
  return { error: { code, messageKey, params } };
}

export function submissionCommitHttpError(error: SubmissionCommitError): HttpException {
  const definition = COMMIT_ERROR_DEFINITIONS[error.code];
  return new HttpException(body(error.code, definition.messageKey, error.params), definition.status);
}

export function bindingHttpError(error: BindingError): HttpException {
  const definition = BINDING_ERROR_DEFINITIONS[error.code];
  return new HttpException(body(error.code, definition.messageKey, error.params), definition.status);
}

export function exportHttpError(error: ExportError): HttpException {
  const definition = EXPORT_ERROR_DEFINITIONS[error.code];
  return new HttpException(body(error.code, definition.messageKey, error.params), definition.status);
}

export function issuanceHttpError(error: IssuanceError): HttpException {
  const definition = ISSUANCE_ERROR_DEFINITIONS[error.code];
  return new HttpException(body(error.code, definition.messageKey, error.params), definition.status);
}

export function objectiveResultHttpError(error: ObjectiveResultError): HttpException {
  const definition = OBJECTIVE_RESULT_ERROR_DEFINITIONS[error.code];
  return new HttpException(body(error.code, definition.messageKey, error.params), definition.status);
}

export function meHttpError(error: MeError): HttpException {
  return new HttpException(
    body(error.code, 'api.error.internal', error.params),
    HttpStatus.NOT_FOUND,
  );
}

export function administrationHttpError(error: AdministrationError): HttpException {
  return new HttpException(
    body(error.code, 'administration.error.unauthorised', error.params),
    HttpStatus.FORBIDDEN,
  );
}

export function draftPatchHttpError(error: DraftPatchError): HttpException {
  const status = error.code === 'NOT_FOUND'
    ? HttpStatus.NOT_FOUND
    : error.code === 'UNAUTHORISED'
      ? HttpStatus.FORBIDDEN
      : HttpStatus.CONFLICT;
  const messageKey = error.code === 'DRAFT_CELL_INVALID'
    ? 'submission.error.draftCellInvalid'
    : error.code === 'ILLEGAL_TRANSITION'
      ? 'submission.error.illegalTransition'
      : error.code === 'UNAUTHORISED'
        ? 'submission.error.unauthorised'
        : 'submission.error.notFound';
  return new HttpException(body(error.code, messageKey, error.params), status);
}

export function requestContextHttpError(error: RequestContextError): HttpException {
  return new HttpException(
    body('REQUEST_CONTEXT_INVALID', 'api.error.requestContextInvalid'),
    HttpStatus.UNAUTHORIZED,
  );
}

export function validationHttpError(error: unknown): HttpException {
  const issues = isZodError(error)
    ? error.issues.map((issue) => ({ path: issue.path, code: issue.code }))
    : [];
  return new HttpException(
    body('VALIDATION_FAILED', 'api.error.validationFailed', { issues }),
    HttpStatus.BAD_REQUEST,
  );
}

function isZodError(error: unknown): error is {
  readonly issues: readonly { readonly path: readonly (string | number)[]; readonly code: string }[];
} {
  return typeof error === 'object'
    && error !== null
    && Array.isArray((error as { issues?: unknown }).issues);
}

export function mapApiError(error: unknown): HttpException {
  if (error instanceof HttpException) return error;
  if (error instanceof AdministrationError) return administrationHttpError(error);
  if (error instanceof AuthorizationError) {
    return new HttpException(
      body(error.code, 'submission.error.unauthorised', error.params),
      HttpStatus.FORBIDDEN,
    );
  }
  if (error instanceof SubmissionCommitError) return submissionCommitHttpError(error);
  if (error instanceof DraftPatchError) return draftPatchHttpError(error);
  if (error instanceof BindingError) return bindingHttpError(error);
  if (error instanceof ExportError) return exportHttpError(error);
  if (error instanceof IssuanceError) return issuanceHttpError(error);
  if (error instanceof ObjectiveResultError) return objectiveResultHttpError(error);
  if (error instanceof MeError) return meHttpError(error);
  if (error instanceof RequestContextError) return requestContextHttpError(error);
  // The response stays a key with no detail — a stack trace is not something a
  // finance department should receive (D29, and it leaks schema). But an
  // unmapped error that leaves no trace at all is undiagnosable in production,
  // so it goes to the JSON log on the way out.
  Logger.error(
    error instanceof Error ? error.stack ?? error.message : String(error),
    'UnmappedApiError',
  );
  return new HttpException(body('INTERNAL_ERROR', 'api.error.internal'), HttpStatus.INTERNAL_SERVER_ERROR);
}
