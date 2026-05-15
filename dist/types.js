/**
 * Browser-compatible SKILL Dynamic Loading System
 *
 * Architecture:
 * - SkillParser: Parses SKILL.md frontmatter and content
 * - SkillRegistry: In-memory registry with search capabilities
 * - SkillLoader: Fetches skills from remote URLs
 * - SkillEngine: Integrates with pi-agent-core for tool execution
 */
// ============================================================================
// Constants
// ============================================================================
const FRONTMATTER_REGEX = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;
const DEFAULT_SKILL_INDEX_URL = 'https://clawhub.ai/api/skills';
const SKILL_FILE_NAME = 'SKILL.md';
export const VERSION = '1.0.0';
//# sourceMappingURL=types.js.map