/**
 * Browser SKILL System - Main Entry Point
 *
 * A complete skill loading and management system for browser environments.
 * Integrates with pi-agent-core for tool-based skill execution.
 *
 * @example
 * ```typescript
 * import { createSkillSystem } from 'pi-agent-core-browser-skills';
 *
 * const system = createSkillSystem({
 *   sources: {
 *     sources: [
 *       { name: 'clawhub', baseUrl: 'https://clawhub.ai/skills' },
 *     ],
 *   },
 * });
 *
 * // Load a skill from URL
 * await system.loader.load('github');
 *
 * // Or with source:name format
 * await system.loader.load('clawhub:github');
 *
 * // Search skills
 * const results = system.registry.search({ query: 'github' });
 *
 * // Execute a skill tool
 * const result = await system.engine.executeTool('invoke_skill_github', {
 *   action: 'info'
 * });
 * ```
 */
import { SkillRegistry } from './registry.js';
import { SkillLoader, type SkillSourcesConfig } from './loader.js';
import { SkillEngine } from './engine.js';
import { SkillStorage, type StorageConfig, type StorageStats, type VersionCheckResult } from './storage.js';
export { SkillRegistry } from './registry.js';
export { SkillLoader } from './loader.js';
export { SkillEngine, createSkillEngine } from './engine.js';
export { SkillStorage, getDefaultStorage } from './storage.js';
export { parseSkill } from './parser.js';
export { ContextCompressor, createContextCompressor, extractiveSummarize } from './compressor.js';
export type { CompressionOptions, CompressionResult, CompressionStrategy } from './compressor.js';
export type { SkillIndex, SkillIndexEntry, LoadFromIndexOptions, LoadFromIndexResult, SkillSource, LoadOptions, SkillSourcesConfig } from './loader.js';
export type { SkillToolDefinition, SkillInvocationContext, SkillInvocationResult } from './engine.js';
export type { StoredSkill } from './storage.js';
export type { StorageConfig, StorageStats, VersionCheckResult };
export type { ParsedSkill, SkillFrontmatter, SkillSearchOptions, SkillSearchResult, SkillLoadOptions, SkillLoadResult, RegistryEvent, RegistryEventCallback, SkillInstallSpec, } from './types';
/**
 * Create a complete skill system with all components wired up
 *
 * Note: No default sources are configured. Call configureSources() after creation
 * or pass sources in options.
 */
export declare function createSkillSystem(options?: {
    maxConcurrent?: number;
    storage?: SkillStorage;
    storageConfig?: Partial<StorageConfig>;
    sources?: SkillSourcesConfig;
}): {
    registry: SkillRegistry;
    loader: SkillLoader;
    engine: SkillEngine;
    storage: SkillStorage;
    /**
     * Quick load a skill from configured source
     * Requires sources to be configured first
     */
    loadSkill(skillName: string): Promise<boolean>;
    /**
     * Quick load multiple skills from configured sources
     * Requires sources to be configured first
     */
    loadSkills(skillNames: string[]): Promise<{
        loaded: number;
        failed: number;
    }>;
    /**
     * Search available skills
     */
    search(query: string, limit?: number): import("./types").SkillSearchResult[];
    /**
     * Get skill by name
     */
    getSkill(name: string): import("./types").ParsedSkill | undefined;
    /**
     * Enable/disable skill
     */
    setSkillEnabled(name: string, enabled: boolean): boolean;
    /**
     * Get storage statistics
     */
    getStorageStats(): Promise<StorageStats>;
    /**
     * Check version for a skill
     */
    checkSkillVersion(skillName: string, remoteVersion: string): Promise<VersionCheckResult>;
    /**
     * Get skills that need refresh (older than maxAge)
     */
    getStaleSkills(): Promise<import("./types").ParsedSkill[]>;
    /**
     * Clear all cached skills from storage
     */
    clearStorage(): Promise<void>;
};
export declare const SkillDemo: {
    createSkillSystem: typeof createSkillSystem;
};
export declare const VERSION = "1.0.0";
//# sourceMappingURL=index.d.ts.map