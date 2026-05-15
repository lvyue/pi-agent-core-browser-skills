/**
 * SkillLoader - Fetches and caches skills from remote URLs
 *
 * Features:
 * - Fetch individual skills or skill indexes
 * - HTTP caching with ETag/Last-Modified support
 * - Concurrent loading with rate limiting
 * - Retry logic for transient failures
 * - Browser-compatible (uses fetch API)
 * - IndexedDB persistence with version management
 */
import type { ParsedSkill, SkillLoadOptions, SkillLoadResult } from './types';
import { SkillRegistry } from './registry';
import { SkillStorage, type VersionCheckResult } from './storage';
export interface SkillIndexEntry {
    name: string;
    description: string;
    url: string;
    version?: string;
    tags?: string[];
    /** Optional custom metadata */
    meta?: Record<string, unknown>;
}
export interface SkillIndex {
    skills: SkillIndexEntry[];
    updatedAt: string;
}
export interface SkillSource {
    /** URL or path to the skill directory */
    url: string;
    /** Skill name (extracted from URL if not provided) */
    name?: string;
    /** Optional version (ETag, Last-Modified, or custom) */
    version?: string;
}
export interface LoadOptions {
    /** Skill name or URL */
    source: string;
    /** Custom base URL (overrides default) */
    baseUrl?: string;
    /** Force reload even if cached */
    forceReload?: boolean;
    /** HTTP headers */
    headers?: Record<string, string>;
    /** Request credentials */
    credentials?: RequestCredentials;
}
export interface LoadFromIndexOptions {
    indexUrl: string;
    skillNames?: string[];
    concurrency?: number;
    headers?: Record<string, string>;
    credentials?: RequestCredentials;
    signal?: AbortSignal;
}
export interface LoadFromIndexResult {
    loaded: ParsedSkill[];
    failed: Array<{
        name: string;
        error: string;
    }>;
    index?: SkillIndex;
}
/**
 * Skill source configuration (no built-in defaults)
 */
export interface SkillSourceConfig {
    name: string;
    baseUrl: string;
    indexUrl?: string;
}
/**
 * Skill sources registry - fully configurable, no built-in defaults
 */
export interface SkillSourcesConfig {
    sources: SkillSourceConfig[];
}
/**
 * SkillLoader - Handles remote skill fetching with IndexedDB persistence
 * and support for custom source locations
 */
export declare class SkillLoader {
    private registry;
    private storage;
    private cache;
    private fetchOptions;
    private pendingRequests;
    private maxConcurrent;
    private versionMap;
    private sources;
    private sourceUrls;
    private sourceIndexes;
    constructor(registry: SkillRegistry, options?: {
        maxConcurrent?: number;
        storage?: SkillStorage;
        sources?: SkillSourcesConfig;
    });
    /**
     * Set default fetch options for all requests
     */
    setFetchOptions(options: RequestInit): void;
    /**
     * Configure custom skill sources (completely replaces any existing config)
     *
     * @example
     * ```typescript
     * loader.configureSources({
     *   sources: [
     *     { name: 'clawhub', baseUrl: 'https://clawhub.ai/skills', indexUrl: 'https://clawhub.ai/api/skills/index.json' },
     *     { name: 'internal', baseUrl: 'https://internal.example.com/skills' },
     *     { name: 'local', baseUrl: '/local/skills' },
     *   ],
     * });
     *
     * // Now you can load from custom sources:
     * await loader.loadFromSource('github', { source: 'internal' });
     * await loader.loadFromSource('my-skill', { source: 'local' });
     * ```
     */
    configureSources(config: SkillSourcesConfig): void;
    /**
     * Get configured sources
     */
    getSources(): SkillSourcesConfig;
    /**
     * Resolve a skill source to a full URL
     *
     * Supports:
     * - Full URLs: 'https://example.com/skills/my-skill/SKILL.md'
     * - Source:name: 'clawhub:github' or 'internal:my-skill'
     * - Just name: 'github' (uses first configured source or throws if none)
     */
    resolveSkillUrl(skillOrUrl: string, sourceName?: string): {
        url: string;
        name: string;
    };
    /**
     * Load a skill from a specific source
     *
     * @param skillName - Skill name (e.g., 'github')
     * @param source - Source name (e.g., 'clawhub', 'internal', 'local')
     */
    loadFromSource(skillName: string, options?: {
        source?: string;
        forceReload?: boolean;
        headers?: Record<string, string>;
    }): Promise<SkillLoadResult>;
    /**
     * Load multiple skills from a specific source
     */
    loadManyFromSource(skillNames: string[], options?: {
        source?: string;
        concurrency?: number;
        forceReload?: boolean;
        headers?: Record<string, string>;
    }): Promise<LoadFromIndexResult>;
    /**
     * Load a skill from multiple sources (first successful wins)
     */
    loadWithFallback(skillName: string, sources?: string[], options?: {
        forceReload?: boolean;
        headers?: Record<string, string>;
    }): Promise<SkillLoadResult>;
    /**
     * Load a single skill from a URL (with IndexedDB caching)
     */
    load(options: SkillLoadOptions): Promise<SkillLoadResult>;
    /**
     * Load with version check - only fetches if remote version differs
     */
    loadWithVersionCheck(options: SkillLoadOptions & {
        remoteVersion?: string;
    }): Promise<SkillLoadResult & {
        fromCache: boolean;
        versionChanged: boolean;
    }>;
    /**
     * Check version status for a skill
     */
    checkVersion(skillName: string, remoteVersion: string): Promise<VersionCheckResult>;
    /**
     * Get skills that need refresh
     */
    getStaleSkills(): Promise<ParsedSkill[]>;
    /**
     * Load skills from a manifest/index URL
     *
     * @example
     * ```typescript
     * const result = await loader.loadFromIndex({
     *   indexUrl: 'https://clawhub.ai/api/skills/index.json',
     *   skillNames: ['github', 'weather'],
     * });
     * ```
     */
    loadFromIndex(options: LoadFromIndexOptions): Promise<LoadFromIndexResult>;
    /**
     * Load a skill by name from a specific source (deprecated: use loadFromSource)
     * @deprecated Use loadFromSource() instead
     */
    loadFromClawHub(skillName: string, options?: {
        baseUrl?: string;
        forceReload?: boolean;
        headers?: Record<string, string>;
    }): Promise<SkillLoadResult>;
    /**
     * Load multiple skills by name from a specific source
     * @deprecated Use loadManyFromSource() instead
     */
    loadMultipleFromClawHub(skillNames: string[], options?: {
        baseUrl?: string;
        concurrency?: number;
        forceReload?: boolean;
        headers?: Record<string, string>;
    }): Promise<LoadFromIndexResult>;
    /**
     * Refresh all cached skills
     */
    refreshAll(options?: {
        concurrency?: number;
        headers?: Record<string, string>;
    }): Promise<{
        refreshed: number;
        failed: number;
    }>;
    /**
     * Clear the cache
     */
    clearCache(): void;
    /**
     * Get cache status
     */
    getCacheStatus(): Array<{
        url: string;
        cachedAt: number;
        expired: boolean;
    }>;
    /**
     * Fetch with concurrency limit
     */
    private fetchWithLimit;
    /**
     * Load multiple URLs concurrently
     */
    private loadConcurrently;
    /**
     * Check if a cache entry is expired (1 hour TTL)
     */
    private isExpired;
    /**
     * Extract skill name from URL
     */
    private _extractSkillName;
    private delay;
}
//# sourceMappingURL=loader.d.ts.map