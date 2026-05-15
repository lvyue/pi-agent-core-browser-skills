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
import { SkillLoader } from './loader.js';
import { SkillEngine } from './engine.js';
import { SkillStorage } from './storage.js';
// Core exports
export { SkillRegistry } from './registry.js';
export { SkillLoader } from './loader.js';
export { SkillEngine, createSkillEngine } from './engine.js';
export { SkillStorage, getDefaultStorage } from './storage.js';
export { parseSkill } from './parser.js';
export { ContextCompressor, createContextCompressor, extractiveSummarize } from './compressor.js';
/**
 * Create a complete skill system with all components wired up
 *
 * Note: No default sources are configured. Call configureSources() after creation
 * or pass sources in options.
 */
export function createSkillSystem(options) {
    const storage = options?.storage || new SkillStorage(options?.storageConfig);
    const registry = new SkillRegistry();
    const loader = new SkillLoader(registry, {
        maxConcurrent: options?.maxConcurrent,
        storage,
        sources: options?.sources,
    });
    const engine = new SkillEngine(registry, loader);
    // Initialize storage and restore cached skills
    storage.init().then(async () => {
        const cached = await storage.getAll();
        for (const skill of cached) {
            registry.add(skill);
        }
    });
    return {
        registry,
        loader,
        engine,
        storage,
        /**
         * Quick load a skill from configured source
         * Requires sources to be configured first
         */
        async loadSkill(skillName) {
            const result = await loader.load({ source: skillName });
            return result.success;
        },
        /**
         * Quick load multiple skills from configured sources
         * Requires sources to be configured first
         */
        async loadSkills(skillNames) {
            const result = await loader.loadManyFromSource(skillNames);
            return {
                loaded: result.loaded.length,
                failed: result.failed.length,
            };
        },
        /**
         * Search available skills
         */
        search(query, limit = 10) {
            return registry.search({ query, enabledOnly: true, limit });
        },
        /**
         * Get skill by name
         */
        getSkill(name) {
            return registry.get(name);
        },
        /**
         * Enable/disable skill
         */
        setSkillEnabled(name, enabled) {
            return enabled ? registry.enable(name) : registry.disable(name);
        },
        /**
         * Get storage statistics
         */
        async getStorageStats() {
            return storage.getStats();
        },
        /**
         * Check version for a skill
         */
        async checkSkillVersion(skillName, remoteVersion) {
            return storage.checkVersion(skillName, remoteVersion);
        },
        /**
         * Get skills that need refresh (older than maxAge)
         */
        async getStaleSkills() {
            return loader.getStaleSkills();
        },
        /**
         * Clear all cached skills from storage
         */
        async clearStorage() {
            return storage.clear();
        },
    };
}
// For UMD bundle compatibility (exposes as window.SkillDemo)
export const SkillDemo = { createSkillSystem };
export const VERSION = '1.0.0';
//# sourceMappingURL=index.js.map