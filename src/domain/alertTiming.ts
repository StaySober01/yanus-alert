export const DEFAULT_YANUS_ALERT_SECONDS = 13;
export const DEFAULT_BUFF_MIN_NUMBER = 20;
export const MAX_BUFF_NUMBER = 9999;
export const DEFAULT_BUFF_ALERT_DELAY_SECONDS = 2;
export const MAX_BUFF_ALERT_DELAY_SECONDS = 120;

export function validBuffMinNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_BUFF_NUMBER;
}

export function validBuffAlertDelaySeconds(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= MAX_BUFF_ALERT_DELAY_SECONDS && Number.isInteger(value * 10);
}

export function validAlertSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 120;
}
