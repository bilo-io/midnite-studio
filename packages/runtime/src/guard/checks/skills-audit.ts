import type { SecurityFinding, SecurityFindingSeverity, SkillAuditFinding } from '@midnite/studio-shared';

import { createGuardFinding, type GuardCheck } from '../check';

export const SKILLS_AUDIT_CHECK_ID = 'skills-audit';

const asAudits = (raw: unknown): SkillAuditFinding[] => (Array.isArray(raw) ? (raw as SkillAuditFinding[]) : []);

const TITLES: Record<SkillAuditFinding['kind'], string> = {
  'prompt-injection': 'Prompt injection in an installed skill or plugin',
  'suspicious-network': 'Skill or plugin script calls an untrusted host',
  'binary-file': 'Skill or plugin ships a compiled binary',
};

/**
 * Phase 122 Theme C, plugins and skills: Phase 121 H's directory audit re-run on every sweep over the skills and
 * plugins installed under `~/.claude`, `~/.codex`, `~/.agents` and each open repo, so one that changed or arrived
 * since the last look is reported without the user opening the Chats `/` picker. A finding is one (kind, skill, file,
 * line) and carries the file and line in the evidence, never the matched text. Nothing here deletes or edits a skill:
 * the user decides, so there is no remediation action.
 */
export const skillsAuditCheck: GuardCheck = {
  id: SKILLS_AUDIT_CHECK_ID,
  title: 'Installed skills and plugins',
  category: 'agent',
  needs: ['skillAudits'],
  run(inputs): SecurityFinding[] {
    const out: SecurityFinding[] = [];
    const seen = new Set<string>();
    for (const a of asAudits(inputs['skillAudits'])) {
      const file = typeof a.details?.['file'] === 'string' ? a.details['file'] : '';
      const line = typeof a.details?.['line'] === 'number' ? a.details['line'] : '';
      if (!(a.kind in TITLES)) continue;
      // Keyed by name, not path: this repo mirrors `.claude/skills` and `.agents/skills`, and one bad skill is one finding.
      const subject = `${a.kind}:${a.skillName}:${file}:${line}`;
      if (seen.has(subject)) continue;
      seen.add(subject);
      const severity: SecurityFindingSeverity = a.severity;
      out.push(
        createGuardFinding({
          check: skillsAuditCheck,
          subject,
          severity,
          title: `${TITLES[a.kind]}: ${a.skillName}`,
          detail: `${a.message}. Review the skill before an agent runs it; remove it if you did not install it.`,
          evidence: [{ kind: 'path', path: file === '' ? a.skillPath : `${a.skillPath}/${file}` }],
        }),
      );
    }
    return out;
  },
};
