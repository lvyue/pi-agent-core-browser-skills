/**
 * SkillEngine - Integrates Skills with pi-agent-core tool system
 * 
 * This module bridges the SKILL system with the agent runtime:
 * - Converts Skills to AgentTools
 * - Manages skill-to-tool mapping
 * - Handles skill invocation
 * - Integrates with the agent's tool execution pipeline
 */

import type {
  ParsedSkill,
  SkillFrontmatter,
} from './types';
import { SkillRegistry } from './registry';
import { SkillLoader } from './loader';

// ============================================================================
// Types - AgentTool compatible interfaces
// ============================================================================

export interface SkillToolDefinition {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface SkillInvocationContext {
  skillName: string;
  command?: string;
  args?: Record<string, unknown>;
  invokeAsTool?: boolean;
}

export interface SkillInvocationResult {
  success: boolean;
  output?: string;
  error?: string;
  metadata?: Record<string, unknown>;
}

// ============================================================================
// SkillEngine
// ============================================================================

export class SkillEngine {
  private registry: SkillRegistry;
  private loader: SkillLoader;
  private toolDefinitions: Map<string, SkillToolDefinition> = new Map();
  private invocationHandlers: Map<string, (ctx: SkillInvocationContext) => Promise<SkillInvocationResult>> = new Map();
  
  constructor(registry: SkillRegistry, loader: SkillLoader) {
    this.registry = registry;
    this.loader = loader;
    
    // Listen for registry changes to update tool definitions
    this.registry.on(event => {
      if (event.type === 'skill_added' || event.type === 'skill_updated') {
        this.registerSkillAsTool(event.skill!);
      } else if (event.type === 'skill_removed') {
        this.unregisterTool(event.skillName);
      }
    });
  }
  
  // ==========================================================================
  // Tool Registration
  // ==========================================================================
  
  /**
   * Convert a skill to an agent tool definition
   */
  createToolDefinition(skill: ParsedSkill): SkillToolDefinition {
    const fm = skill.frontmatter;
    
    // If skill has command dispatch, create a tool-like interface
    if (fm.commandDispatch === 'tool') {
      return {
        name: `skill_${fm.name}`,
        description: fm.description,
        parameters: {
          type: 'object',
          properties: {
            command: {
              type: 'string',
              description: 'Command to execute',
            },
          },
          required: ['command'],
        },
      };
    }
    
    // Otherwise, create a skill invocation tool
    return {
      name: `invoke_skill_${fm.name}`,
      description: fm.description,
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['invoke', 'info', 'enable', 'disable'],
            description: 'Action to perform',
          },
          context: {
            type: 'object',
            description: 'Context for skill invocation',
          },
        },
      },
    };
  }
  
  /**
   * Register a skill as a tool in the engine
   */
  registerSkillAsTool(skill: ParsedSkill): void {
    const def = this.createToolDefinition(skill);
    this.toolDefinitions.set(def.name, def);
    
    // Set up invocation handler
    this.invocationHandlers.set(def.name, async (ctx) => {
      return this.executeSkill(skill, ctx);
    });
  }
  
  /**
   * Unregister a tool
   */
  unregisterTool(skillName: string): void {
    const toolName = `invoke_skill_${skillName}`;
    this.toolDefinitions.delete(toolName);
    this.invocationHandlers.delete(toolName);
    
    // Also check for command dispatch tools
    const cmdToolName = `skill_${skillName}`;
    this.toolDefinitions.delete(cmdToolName);
    this.invocationHandlers.delete(cmdToolName);
  }
  
  /**
   * Get all registered tool definitions
   */
  getToolDefinitions(): SkillToolDefinition[] {
    return Array.from(this.toolDefinitions.values());
  }
  
  /**
   * Get a tool definition by name
   */
  getToolDefinition(name: string): SkillToolDefinition | undefined {
    return this.toolDefinitions.get(name);
  }
  
  /**
   * Check if a tool is registered
   */
  hasTool(name: string): boolean {
    return this.toolDefinitions.has(name);
  }
  
  // ==========================================================================
  // Tool Execution
  // ==========================================================================
  
  /**
   * Execute a skill by tool name
   */
  async executeTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<SkillInvocationResult> {
    const handler = this.invocationHandlers.get(toolName);
    if (!handler) {
      return { success: false, error: `Unknown tool: ${toolName}` };
    }
    
    try {
      const ctx: SkillInvocationContext = {
        skillName: toolName.replace(/^(invoke_skill_|skill_)/, ''),
        args,
      };
      
      // Handle different action types for invoke_skill_ tools
      if (toolName.startsWith('invoke_skill_')) {
        const action = args.action as string || 'invoke';
        if (action === 'info') {
          return this.getSkillInfo(ctx.skillName);
        }
        if (action === 'enable') {
          const enabled = this.registry.enable(ctx.skillName);
          return { success: enabled, output: enabled ? 'Enabled' : 'Already enabled or not found' };
        }
        if (action === 'disable') {
          const disabled = this.registry.disable(ctx.skillName);
          return { success: disabled, output: disabled ? 'Disabled' : 'Already disabled or not found' };
        }
        ctx.args = args.context as Record<string, unknown>;
      } else if (toolName.startsWith('skill_')) {
        // Command dispatch tool - args.command contains the raw command
        ctx.command = args.command as string;
        ctx.invokeAsTool = true;
      }
      
      return await handler(ctx);
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  
  /**
   * Execute a skill by name
   */
  async executeSkill(
    skill: ParsedSkill,
    ctx: SkillInvocationContext
  ): Promise<SkillInvocationResult> {
    const fm = skill.frontmatter;
    
    // Handle command dispatch skills
    if (fm.commandDispatch === 'tool' && fm.commandTool) {
      return {
        success: true,
        output: `[Would dispatch to tool: ${fm.commandTool}]`,
        metadata: {
          toolName: fm.commandTool,
          command: ctx.command,
          argMode: fm.commandArgMode,
        },
      };
    }
    
    // Default: return skill info and content reference
    return {
      success: true,
      output: this.formatSkillForAgent(skill),
      metadata: {
        skillName: skill.name,
        hasInstructions: skill.content.length > 0,
      },
    };
  }
  
  /**
   * Get formatted skill information for agent context
   */
  formatSkillForAgent(skill: ParsedSkill): string {
    const lines: string[] = [
      `## ${skill.name}`,
      ``,
      skill.description,
      ``,
    ];
    
    if (skill.tags.length > 0) {
      lines.push(`Tags: ${skill.tags.join(', ')}`);
    }
    
    if (skill.frontmatter.metadata?.openclaw?.requires) {
      const req = skill.frontmatter.metadata.openclaw.requires;
      if (req.bins?.length) lines.push(`Requires: ${req.bins.join(', ')}`);
      if (req.env?.length) lines.push(`Env vars: ${req.env.join(', ')}`);
    }
    
    lines.push(``);
    lines.push(`Instructions:`);
    lines.push(skill.content.slice(0, 500)); // First 500 chars as preview
    
    return lines.join('\n');
  }
  
  /**
   * Get skill information
   */
  private getSkillInfo(skillName: string): SkillInvocationResult {
    const skill = this.registry.get(skillName);
    if (!skill) {
      return { success: false, error: `Skill not found: ${skillName}` };
    }
    
    return {
      success: true,
      output: this.formatSkillForAgent(skill),
      metadata: {
        name: skill.name,
        enabled: skill.enabled,
        loadedAt: skill.loadedAt,
        tags: skill.tags,
      },
    };
  }
  
  // ==========================================================================
  // Agent Integration Helpers
  // ==========================================================================
  
  /**
   * Generate system prompt section listing available skills
   */
  generateSkillsPrompt(): string {
    const enabled = this.registry.getEnabled();
    
    if (enabled.length === 0) {
      return '';
    }
    
    const lines: string[] = [
      '## Available Skills',
      '',
    ];
    
    for (const skill of enabled) {
      lines.push(`- **${skill.name}**: ${skill.description}`);
      if (skill.tags.length > 0) {
        lines.push(`  Tags: ${skill.tags.join(', ')}`);
      }
    }
    
    return lines.join('\n');
  }
  
  /**
   * Generate tool descriptions for agent tool selection
   */
  generateToolDescriptions(): string {
    const tools = this.getToolDefinitions();
    
    if (tools.length === 0) {
      return '';
    }
    
    const lines: string[] = [
      '## Skill Tools',
      '',
    ];
    
    for (const tool of tools) {
      lines.push(`- **${tool.name}**: ${tool.description}`);
    }
    
    return lines.join('\n');
  }
  
  /**
   * Get skill by name (convenience method)
   */
  getSkill(name: string): ParsedSkill | undefined {
    return this.registry.get(name);
  }
  
  /**
   * Search skills and return formatted results
   */
  searchSkills(query: string, limit = 10): string {
    const results = this.registry.search({ query, enabledOnly: true, limit });
    
    if (results.length === 0) {
      return `No skills found matching "${query}"`;
    }
    
    const lines: string[] = [
      `Found ${results.length} skill(s):`,
      '',
    ];
    
    for (const { skill, score, matchedFields } of results) {
      lines.push(`### ${skill.name} (relevance: ${score})`);
      lines.push(skill.description);
      lines.push(`Tags: ${skill.tags.join(', ')}`);
      if (matchedFields.length > 0) {
        lines.push(`Matched: ${matchedFields.join(', ')}`);
      }
      lines.push('');
    }
    
    return lines.join('\n');
  }
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Create a fully configured SkillEngine with registry and loader
 */
export function createSkillEngine(options?: {
  registry?: SkillRegistry;
  loader?: SkillLoader;
}): SkillEngine {
  const registry = options?.registry || new SkillRegistry();
  const loader = options?.loader || new SkillLoader(registry);
  return new SkillEngine(registry, loader);
}
