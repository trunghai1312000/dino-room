/**
 * Feature flag for Telegram integration.
 * Keep all Telegram code intact; re-enable in a later release after reviewing remote Full access.
 *
 * When re-enabling, also restore `dinoroom.telegram.enabled` and `dinoroom.telegram.apiUrl`
 * in `package.json` `contributes.configuration.properties` and remove the `when: "false"` guards:
 * ```json
 * "dinoroom.telegram.enabled": {
 *   "type": "boolean",
 *   "default": true,
 *   "markdownDescription": "%config.telegram.enabled%"
 * },
 * "dinoroom.telegram.apiUrl": {
 *   "type": "string",
 *   "default": "https://api.telegram.org",
 *   "scope": "application",
 *   "markdownDescription": "%config.telegram.apiUrl%"
 * }
 * ```
 */
export let TELEGRAM_FEATURE: boolean = false;

/** Enables/disables Telegram only inside automated tests without changing the default shipped value. */
export function setTelegramFeatureForTest(enabled: boolean): void {
  TELEGRAM_FEATURE = enabled;
}
