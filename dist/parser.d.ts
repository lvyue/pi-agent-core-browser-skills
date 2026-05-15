/**
 * SkillParser - Parses SKILL.md frontmatter and content
 *
 * Supports:
 * - YAML frontmatter extraction
 * - Single-line frontmatter keys (AgentSkills spec compliant)
 * - Metadata JSON parsing (both openclaw and legacy clawdbot formats)
 */
import type { ParsedSkill } from './types';
interface ParseResult {
    frontmatter: Record<string, unknown>;
    content: string;
}
/**
 * Parse YAML frontmatter from SKILL.md text
 *
 * @example
 * ```markdown
 * ---
 * name: my-skill
 * description: A useful skill
 * ---
 * # Skill Content
 * ```
 */
export declare function parseFrontmatter(text: string): ParseResult | null;
/**
 * Parse SKILL.md text into a ParsedSkill
 */
export declare function parseSkill(text: string, source?: string): ParsedSkill;
/**
 * Parse SKILL.md from a URL response
 */
export declare function parseSkillFromResponse(response: Response, source: string): Promise<ParsedSkill>;
/**
 * Check if a skill is eligible for the current platform
 */
export declare function isSkillEligibleForPlatform(skill: ParsedSkill, platform?: string): boolean;
/**
 * Check if a skill's binary requirements are met
 */
export declare function checkSkillBinRequirements(skill: ParsedSkill, availableBins: Set<string>): {
    met: boolean;
    missing: string[];
};
export {};
//# sourceMappingURL=parser.d.ts.map