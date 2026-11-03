import type { MessageKey } from '@/i18n';
import { t } from '@/i18n';
import type { Tr } from '@/lib/video/types';

/** The app translator as the plain `Tr` the video core takes (keys are checked by the i18n parity test). */
export const appTr: Tr = (key, params) => t(key as MessageKey, params);
