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
// Types
// ============================================================================

export interface SkillFrontmatter {
  name: string;
  description: string;
  homepage?: string;
  emoji?: string;
  os?: ('darwin' | 'linux' | 'win32')[];
  userInvocable?: boolean;
  disableModelInvocation?: boolean;
  commandDispatch?: 'tool';
  commandTool?: string;
  commandArgMode?: 'raw';
  metadata?: {
    openclaw?: {
      always?: boolean;
      os?: string[];
      requires?: {
        bins?: string[];
        anyBins?: string[];
        env?: string[];
        config?: string[];
      };
      primaryEnv?: string;
      homepage?: string;
      emoji?: string;
      install?: SkillInstallSpec[];
    };
  };
}

export interface SkillInstallSpec {
  id?: string;
  kind: 'brew' | 'node' | 'go' | 'uv' | 'download';
  label?: string;
  bins?: string[];
  os?: string[];
  formula?: string;
  package?: string;
  module?: string;
  url?: string;
  archive?: string;
  extract?: boolean;
  stripComponents?: number;
  targetDir?: string;
}

export interface ParsedSkill {
  frontmatter: SkillFrontmatter;
  content: string;  // Raw markdown content (without frontmatter)
  rawText: string;  // Original SKILL.md text
  
  // Computed fields
  name: string;
  description: string;
  tags: string[];
  source?: string;  // URL or path where this was loaded from
  
  // Runtime state
  enabled: boolean;
  loadedAt?: number;
  lastRefreshed?: number;
}

export interface SkillSearchOptions {
  query?: string;
  tags?: string[];
  os?: string[];
  enabledOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface SkillSearchResult {
  skill: ParsedSkill;
  score: number;  // Relevance score for text search
  matchedFields: ('name' | 'description' | 'tags' | 'content')[];
}

export interface SkillLoadOptions {
  source: string;
  baseUrl?: string;
  forceReload?: boolean;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
}

export interface SkillLoadResult {
  success: boolean;
  skill?: ParsedSkill;
  error?: string;
}

export interface RegistryEvent {
  type: 'skill_added' | 'skill_removed' | 'skill_updated' | 'skill_enabled' | 'skill_disabled';
  skillName: string;
  skill?: ParsedSkill;
}

export type RegistryEventCallback = (event: RegistryEvent) => void;

// ============================================================================
// Constants
// ============================================================================

const FRONTMATTER_REGEX = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;
const DEFAULT_SKILL_INDEX_URL = 'https://clawhub.ai/api/skills';
const SKILL_FILE_NAME = 'SKILL.md';

export const VERSION = '1.0.0';
