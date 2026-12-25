// Studio host wrapper for the Guard loop's top-right Findings trigger pill.
import { GuardFindingsTrigger as FeatureGuardFindingsTrigger } from '@midnite/studio-feature-loops/renderer';

import { withStudioLoopsHost } from '../../compose/loops-host';

export const GuardFindingsTrigger = withStudioLoopsHost(FeatureGuardFindingsTrigger);
