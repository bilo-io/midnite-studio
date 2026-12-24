// The onboarding kit files verify-dist.mjs requires inside the packaged `Resources/templates/midnite/`.
// Specific files, not just the directory, so a truncated copy still fails. They come from the kit's own
// sources of truth rather than a hard-coded path: `.template-version` is the one file the scaffold reads
// at runtime (`scaffold/version.ts`), and `KIT_DOCS` is what `scripts/skills/sync-template.mjs` guarantees
// the kit ships. The old check named `.midnite/tasks/_INDEX.md`, which #1722 removed, and only the 0.0.7
// release dry run noticed (nothing in the gate packages the app).
import { KIT, KIT_DOCS } from '../../../../scripts/skills/sync-template.mjs';

/** The kit's directory under `templates/`, e.g. `midnite`. */
export const KIT_DIR = KIT.replace(/^templates\//, '');

/** Kit-relative paths that must exist in the packaged kit. */
export const REQUIRED_KIT_FILES = ['.template-version', ...KIT_DOCS];
