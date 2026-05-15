/**
 * SkillRegistry - In-memory skill registry with search capabilities
 *
 * Features:
 * - Add, remove, enable, disable skills
 * - Full-text search across name, description, content, tags
 * - Filter by tags, OS, platform requirements
 * - Event system for registry changes
 * - Import/export for persistence
 */
import type { ParsedSkill, RegistryEventCallback, SkillSearchOptions, SkillSearchResult, SkillLoadResult } from './types';
export declare class SkillRegistry {
    private skills;
    private listeners;
    private searchIndex;
    constructor();
    /**
     * Add a skill to the registry
     */
    add(skill: ParsedSkill): SkillLoadResult;
    /**
     * Remove a skill from the registry
     */
    remove(name: string): boolean;
    /**
     * Get a skill by name
     */
    get(name: string): ParsedSkill | undefined;
    /**
     * Check if a skill exists
     */
    has(name: string): boolean;
    /**
     * Enable a skill
     */
    enable(name: string): boolean;
    /**
     * Disable a skill
     */
    disable(name: string): boolean;
    /**
     * Toggle a skill's enabled state
     */
    toggle(name: string): boolean;
    /**
     * Get all skills
     */
    getAll(): ParsedSkill[];
    /**
     * Get all enabled skills
     */
    getEnabled(): ParsedSkill[];
    /**
     * Get skills by tag
     */
    getByTag(tag: string): ParsedSkill[];
    /**
     * Get skill count
     */
    get count(): number;
    /**
     * Get enabled skill count
     */
    get enabledCount(): number;
    /**
     * Search skills with flexible filtering and ranking
     */
    search(options?: SkillSearchOptions): SkillSearchResult[];
    /**
     * Quick search returning just skill names
     */
    quickSearch(query: string, limit?: number): string[];
    /**
     * Subscribe to registry events
     */
    on(callback: RegistryEventCallback): () => void;
    /**
     * Emit an event to all listeners
     */
    private emit;
    /**
     * Export registry state for storage
     */
    export(): string;
    /**
     * Import registry state from storage
     */
    import(json: string): {
        loaded: number;
        errors: string[];
    };
    /**
     * Invalidate and clear the search index
     */
    private invalidateSearchIndex;
    /**
     * Get or create the search index
     */
    private getSearchIndex;
    /**
     * Text search with relevance scoring
     */
    private textSearch;
}
//# sourceMappingURL=registry.d.ts.map