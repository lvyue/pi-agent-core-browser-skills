/**
 * SkillParser - Parses SKILL.md frontmatter and content
 * 
 * Supports:
 * - YAML frontmatter extraction
 * - Single-line frontmatter keys (AgentSkills spec compliant)
 * - Metadata JSON parsing (both openclaw and legacy clawdbot formats)
 */

import type { ParsedSkill, SkillFrontmatter } from './types';

interface ParseResult {
  frontmatter: Record<string, unknown>;
  content: string;
}

interface FrontmatterValidationError {
  field: string;
  issue: string;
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
export function parseFrontmatter(text: string): ParseResult | null {
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    // No frontmatter - try to extract name from first heading
    const firstLine = text.split('\n')[0];
    if (firstLine.startsWith('# ')) {
      return {
        frontmatter: { name: firstLine.slice(2).trim().toLowerCase().replace(/\s+/g, '-') },
        content: text
      };
    }
    return null;
  }
  
  const [, frontmatterText, content] = match;
  const frontmatter = parseYamlSimple(frontmatterText);
  
  return {
    frontmatter,
    content: content.trim()
  };
}

/**
 * Simple YAML parser for single-line keys (AgentSkills spec compliant)
 * Handles: key: value, key: "quoted value", key: [array, values]
 */
function parseYamlSimple(text: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = text.split('\n');
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    
    const colonIndex = trimmed.indexOf(':');
    if (colonIndex === -1) continue;
    
    const key = trimmed.slice(0, colonIndex).trim();
    let value: unknown = trimmed.slice(colonIndex + 1).trim();
    
    // Handle empty value
    if (value === '') {
      result[key] = true;
      continue;
    }
    
    // Remove trailing comma for consistency
    if (typeof value === 'string' && value.endsWith(',')) {
      value = value.slice(0, -1).trim();
    }
    
    // Parse quoted strings
    if (typeof value === 'string') {
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      // Parse inline JSON objects/arrays
      else if (value.startsWith('{') || value.startsWith('[')) {
        try {
          value = JSON.parse(value);
        } catch {
          // Keep as string if JSON parse fails
        }
      }
      // Parse boolean
      else if (value === 'true') value = true;
      else if (value === 'false') value = false;
      // Parse numbers
      else if (!isNaN(Number(value)) && value !== '') {
        value = Number(value);
      }
    }
    
    result[key] = value;
  }
  
  return result;
}

/**
 * Parse metadata JSON from frontmatter, supporting both openclaw and legacy clawdbot formats
 */
function parseMetadata(raw: unknown): SkillFrontmatter['metadata'] {
  if (!raw || typeof raw !== 'object') return undefined;
  
  const obj = raw as Record<string, unknown>;
  
  // New openclaw format
  if (obj.openclaw && typeof obj.openclaw === 'object') {
    const oc = obj.openclaw as Record<string, unknown>;
    return {
      openclaw: {
        always: oc.always as boolean | undefined,
        os: oc.os as string[] | undefined,
        requires: oc.requires as { bins?: string[]; anyBins?: string[]; env?: string[]; config?: string[] } | undefined,
        primaryEnv: oc.primaryEnv as string | undefined,
        homepage: oc.homepage as string | undefined,
        emoji: oc.emoji as string | undefined,
        install: oc.install as SkillFrontmatter['metadata'] extends { openclaw: { install: infer I } } ? I : never,
      }
    };
  }
  
  // Legacy clawdbot format - convert to openclaw
  if (obj.clawdbot && typeof obj.clawdbot === 'object') {
    const legacy = obj.clawdbot as Record<string, unknown>;
    return {
      openclaw: {
        requires: {
          bins: legacy.bins as string[] | undefined,
          env: legacy.env as string[] | undefined,
          config: legacy.config as string[] | undefined,
        }
      }
    };
  }
  
  return undefined;
}

/**
 * Extract tags from various frontmatter fields
 */
function extractTags(frontmatter: SkillFrontmatter): string[] {
  const tags: string[] = [];
  
  // From os field
  if (frontmatter.os) {
    tags.push(...frontmatter.os);
  }
  
  // From metadata.openclaw.os
  if (frontmatter.metadata?.openclaw?.os) {
    tags.push(...frontmatter.metadata.openclaw.os);
  }
  
  // From metadata.openclaw.requires
  if (frontmatter.metadata?.openclaw?.requires) {
    const req = frontmatter.metadata.openclaw.requires;
    if (req.bins) tags.push(...req.bins.map(b => `bin:${b}`));
    if (req.env) tags.push(...req.env.map(e => `env:${e}`));
    if (req.config) tags.push(...req.config.map(c => `config:${c}`));
  }
  
  // Command dispatch indicates this is a tool-based skill
  if (frontmatter.commandDispatch === 'tool') {
    tags.push('command-tool');
  }
  
  // User invocable
  if (frontmatter.userInvocable !== false) {
    tags.push('user-invocable');
  }
  
  return [...new Set(tags)];
}

/**
 * Validate required frontmatter fields
 */
function validateFrontmatter(frontmatter: Record<string, unknown>): FrontmatterValidationError[] {
  const errors: FrontmatterValidationError[] = [];
  
  if (!frontmatter.name || typeof frontmatter.name !== 'string') {
    errors.push({ field: 'name', issue: 'Required and must be a string' });
  } else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name)) {
    errors.push({ field: 'name', issue: 'Must be lowercase with hyphens only (e.g., my-skill)' });
  }
  
  if (!frontmatter.description || typeof frontmatter.description !== 'string') {
    errors.push({ field: 'description', issue: 'Required and must be a string' });
  }
  
  return errors;
}

/**
 * Convert raw frontmatter to typed SkillFrontmatter
 */
function normalizeFrontmatter(raw: Record<string, unknown>): SkillFrontmatter {
  const frontmatter: SkillFrontmatter = {
    name: String(raw.name || ''),
    description: String(raw.description || ''),
  };
  
  if (typeof raw.homepage === 'string') frontmatter.homepage = raw.homepage;
  if (typeof raw.emoji === 'string') frontmatter.emoji = raw.emoji;
  if (Array.isArray(raw.os)) frontmatter.os = raw.os as SkillFrontmatter['os'];
  
  if (typeof raw.userInvocable === 'boolean') frontmatter.userInvocable = raw.userInvocable;
  if (typeof raw.disableModelInvocation === 'boolean') frontmatter.disableModelInvocation = raw.disableModelInvocation;
  if (raw.commandDispatch === 'tool') frontmatter.commandDispatch = 'tool';
  if (typeof raw.commandTool === 'string') frontmatter.commandTool = raw.commandTool;
  if (raw.commandArgMode === 'raw') frontmatter.commandArgMode = 'raw';
  
  if (raw.metadata) {
    frontmatter.metadata = parseMetadata(raw.metadata);
  }
  
  return frontmatter;
}

/**
 * Parse SKILL.md text into a ParsedSkill
 */
export function parseSkill(text: string, source?: string): ParsedSkill {
  const parsed = parseFrontmatter(text);
  
  if (!parsed) {
    throw new Error('Invalid SKILL.md format: no frontmatter or title found');
  }
  
  const errors = validateFrontmatter(parsed.frontmatter);
  if (errors.length > 0) {
    const issue = errors.map(e => `${e.field}: ${e.issue}`).join(', ');
    throw new Error(`Invalid SKILL.md frontmatter: ${issue}`);
  }
  
  const frontmatter = normalizeFrontmatter(parsed.frontmatter);
  
  const skill: ParsedSkill = {
    frontmatter,
    content: parsed.content,
    rawText: text,
    name: frontmatter.name,
    description: frontmatter.description,
    tags: extractTags(frontmatter),
    source,
    enabled: true,
    loadedAt: Date.now(),
  };
  
  return skill;
}

/**
 * Parse SKILL.md from a URL response
 */
export async function parseSkillFromResponse(
  response: Response,
  source: string
): Promise<ParsedSkill> {
  if (!response.ok) {
    throw new Error(`Failed to fetch skill from ${source}: ${response.status} ${response.statusText}`);
  }
  
  const text = await response.text();
  return parseSkill(text, source);
}

// ============================================================================
// Utility functions
// ============================================================================

/**
 * Check if a skill is eligible for the current platform
 */
export function isSkillEligibleForPlatform(
  skill: ParsedSkill,
  platform: string = typeof window !== 'undefined' ? window.navigator.platform : 'darwin'
): boolean {
  const os = skill.frontmatter.os || skill.frontmatter.metadata?.openclaw?.os;
  if (!os || os.length === 0) return true;
  return os.includes(platform);
}

/**
 * Check if a skill's binary requirements are met
 */
export function checkSkillBinRequirements(
  skill: ParsedSkill,
  availableBins: Set<string>
): { met: boolean; missing: string[] } {
  const bins = skill.frontmatter.metadata?.openclaw?.requires?.bins || [];
  const missing = bins.filter(b => !availableBins.has(b));
  return { met: missing.length === 0, missing };
}
