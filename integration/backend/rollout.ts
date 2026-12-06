import { z } from 'zod';

// An unset or malformed flag disables practice instead of taking down the merged DSA host.
// Values are case-insensitive: 'True', 'TRUE' and ' true ' all enable it.
const enabledFlag = z.stringbool({ truthy: ['true', '1', 'yes', 'on'], falsy: ['false', '0', 'no', 'off'], case: 'insensitive' })
  .default(false)
  .catch(false);

export function practiceEnabled() {
  return enabledFlag.parse(process.env.PRACTICE_ENABLED?.trim());
}
