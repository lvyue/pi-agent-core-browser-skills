/**
 * SkillEngine - Integrates Skills with pi-agent-core tool system
 *
 * This module bridges the SKILL system with the agent runtime:
 * - Converts Skills to AgentTools
 * - Manages skill-to-tool mapping
 * - Handles skill invocation
 * - Integrates with the agent's tool execution pipeline
 */
import type { ParsedSkill } from './types';
import { SkillRegistry } from './registry';
import { SkillLoader } from './loader';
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
export declare class SkillEngine {
    private registry;
    private loader;
    private toolDefinitions;
    private invocationHandlers;
    constructor(registry: SkillRegistry, loader: SkillLoader);
    /**
     * Convert a skill to an agent tool definition
     */
    createToolDefinition(skill: ParsedSkill): SkillToolDefinition;
    /**
     * Register a skill as a tool in the engine
     */
    registerSkillAsTool(skill: ParsedSkill): void;
    /**
     * Unregister a tool
     */
    unregisterTool(skillName: string): void;
    /**
     * Get all registered tool definitions
     */
    getToolDefinitions(): SkillToolDefinition[];
    /**
     * Get a tool definition by name
     */
    getToolDefinition(name: string): SkillToolDefinition | undefined;
    /**
     * Check if a tool is registered
     */
    hasTool(name: string): boolean;
    /**
     * Execute a skill by tool name
     */
    executeTool(toolName: string, args: Record<string, unknown>): Promise<SkillInvocationResult>;
    /**
     * Execute a skill by name
     */
    executeSkill(skill: ParsedSkill, ctx: SkillInvocationContext): Promise<SkillInvocationResult>;
    /**
     * Get formatted skill information for agent context
     */
    formatSkillForAgent(skill: ParsedSkill): string;
    /**
     * Get skill information
     */
    private getSkillInfo;
    /**
     * Generate system prompt section listing available skills
     */
    generateSkillsPrompt(): string;
    /**
     * Generate tool descriptions for agent tool selection
     */
    generateToolDescriptions(): string;
    /**
     * Get skill by name (convenience method)
     */
    getSkill(name: string): ParsedSkill | undefined;
    /**
     * Search skills and return formatted results
     */
    searchSkills(query: string, limit?: number): string;
}
/**
 * Create a fully configured SkillEngine with registry and loader
 */
export declare function createSkillEngine(options?: {
    registry?: SkillRegistry;
    loader?: SkillLoader;
}): SkillEngine;
//# sourceMappingURL=engine.d.ts.map