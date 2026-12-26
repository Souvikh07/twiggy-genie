export type CommerceErrorCode =
  | "ALLERGEN_CONFLICT"
  | "DIET_CONFLICT"
  | "RESTAURANT_CLOSED"
  | "DIFFERENT_RESTAURANT"
  | "NOT_SERVICEABLE"
  | "OVER_LIMIT"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CART_CHANGED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "OVER_BUDGET_CONFIRMATION_REQUIRED"
  | "NOT_FOUND"
  | "TOO_LATE_TO_CANCEL"
  | "EMPTY_CART"
  | "INVALID_INPUT";

export class CommerceError extends Error {
  readonly code: CommerceErrorCode;
  readonly nextStep: string;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    code: CommerceErrorCode;
    message: string;
    nextStep: string;
    httpStatus?: number;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "CommerceError";
    this.code = params.code;
    this.nextStep = params.nextStep;
    this.httpStatus = params.httpStatus ?? 400;
    this.details = params.details;
  }
}
