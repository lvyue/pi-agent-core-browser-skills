/**
 * SkillEngine - Integrates Skills with pi-agent-core tool system
 *
 * This module bridges the SKILL system with the agent runtime:
 * - Converts Skills to AgentTools
 * - Manages skill-to-tool mapping
 * - Handles skill invocation
 * - Integrates with the agent's tool execution pipeline
 */
import { SkillRegistry } from './registry';
import { SkillLoader } from './loader';
// ============================================================================
// SkillEngine
// ============================================================================
export class SkillEngine {
    constructor(registry, loader) {
        this.toolDefinitions = new Map();
        this.invocationHandlers = new Map();
        this.registry = registry;
        this.loader = loader;
        // Listen for registry changes to update tool definitions
        this.registry.on(event => {
            if (event.type === 'skill_added' || event.type === 'skill_updated') {
                this.registerSkillAsTool(event.skill);
            }
            else if (event.type === 'skill_removed') {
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
    createToolDefinition(skill) {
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
    registerSkillAsTool(skill) {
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
    unregisterTool(skillName) {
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
    getToolDefinitions() {
        return Array.from(this.toolDefinitions.values());
    }
    /**
     * Get a tool definition by name
     */
    getToolDefinition(name) {
        return this.toolDefinitions.get(name);
    }
    /**
     * Check if a tool is registered
     */
    hasTool(name) {
        return this.toolDefinitions.has(name);
    }
    // ==========================================================================
    // Tool Execution
    // ==========================================================================
    /**
     * Execute a skill by tool name
     */
    async executeTool(toolName, args) {
        const handler = this.invocationHandlers.get(toolName);
        if (!handler) {
            return { success: false, error: `Unknown tool: ${toolName}` };
        }
        try {
            const ctx = {
                skillName: toolName.replace(/^(invoke_skill_|skill_)/, ''),
                args,
            };
            // Handle different action types for invoke_skill_ tools
            if (toolName.startsWith('invoke_skill_')) {
                const action = args.action || 'invoke';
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
                ctx.args = args.context;
            }
            else if (toolName.startsWith('skill_')) {
                // Command dispatch tool - args.command contains the raw command
                ctx.command = args.command;
                ctx.invokeAsTool = true;
            }
            return await handler(ctx);
        }
        catch (error) {
            return {
                success: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    /**
     * Execute a skill by name
     */
    async executeSkill(skill, ctx) {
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
    formatSkillForAgent(skill) {
        const lines = [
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
            if (req.bins?.length)
                lines.push(`Requires: ${req.bins.join(', ')}`);
            if (req.env?.length)
                lines.push(`Env vars: ${req.env.join(', ')}`);
        }
        lines.push(``);
        lines.push(`Instructions:`);
        lines.push(skill.content.slice(0, 500)); // First 500 chars as preview
        return lines.join('\n');
    }
    /**
     * Get skill information
     */
    getSkillInfo(skillName) {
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
    generateSkillsPrompt() {
        const enabled = this.registry.getEnabled();
        if (enabled.length === 0) {
            return '';
        }
        const lines = [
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
    generateToolDescriptions() {
        const tools = this.getToolDefinitions();
        if (tools.length === 0) {
            return '';
        }
        const lines = [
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
    getSkill(name) {
        return this.registry.get(name);
    }
    /**
     * Search skills and return formatted results
     */
    searchSkills(query, limit = 10) {
        const results = this.registry.search({ query, enabledOnly: true, limit });
        if (results.length === 0) {
            return `No skills found matching "${query}"`;
        }
        const lines = [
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
export function createSkillEngine(options) {
    const registry = options?.registry || new SkillRegistry();
    const loader = options?.loader || new SkillLoader(registry);
    return new SkillEngine(registry, loader);
}
//# sourceMappingURL=engine.js.map