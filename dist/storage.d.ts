/**
 * SkillStorage - IndexedDB-based persistent storage with version management
 *
 * Features:
 * - Store skills in IndexedDB for offline access
 * - Version tracking per skill
 * - LRU eviction when cache size exceeds limit
 * - Automatic refresh when versions mismatch
 */
import type { ParsedSkill } from './types';
export interface StoredSkill {
    skill: ParsedSkill;
    version: string;
    storedAt: number;
    lastAccessedAt: number;
    accessCount: number;
    source: string;
}
export interface StorageConfig {
    dbName: string;
    storeName: string;
    maxSkills: number;
    maxAgeMs: number;
    versionKey: string;
}
export interface StorageStats {
    totalSkills: number;
    oldestEntry: number | null;
    newestEntry: number | null;
    totalSizeBytes: number;
}
export interface VersionCheckResult {
    upToDate: boolean;
    localVersion?: string;
    remoteVersion?: string;
    needsRefresh: boolean;
}
export declare class SkillStorage {
    private db;
    private config;
    private initPromise;
    constructor(config?: Partial<StorageConfig>);
    init(): Promise<void>;
    private _openDb;
    /**
     * Store a skill with version info
     */
    store(skill: ParsedSkill, version?: string): Promise<void>;
    /**
     * Store multiple skills
     */
    storeMany(skills: ParsedSkill[], versions?: Map<string, string>): Promise<void>;
    /**
     * Retrieve a skill by name
     */
    get(name: string): Promise<ParsedSkill | null>;
    /**
     * Check if a skill exists
     */
    has(name: string): Promise<boolean>;
    /**
     * Remove a skill
     */
    remove(name: string): Promise<boolean>;
    /**
     * Get all stored skills
     */
    getAll(): Promise<ParsedSkill[]>;
    /**
     * Get all stored skills with metadata
     */
    getAllWithMeta(): Promise<StoredSkill[]>;
    /**
     * Get version for a skill
     */
    getVersion(name: string): Promise<string | null>;
    /**
     * Set version for a skill (useful for ETag/Last-Modified based versioning)
     */
    setVersion(name: string, version: string): Promise<void>;
    /**
     * Check if local version matches remote
     */
    checkVersion(name: string, remoteVersion: string): Promise<VersionCheckResult>;
    /**
     * Generate version based on skill content hash
     */
    private _generateVersion;
    private _hashString;
    /**
     * Get storage statistics
     */
    getStats(): Promise<StorageStats>;
    /**
     * Clear all stored skills
     */
    clear(): Promise<void>;
    /**
     * Get skills that need refresh based on age
     */
    getStaleSkills(): Promise<ParsedSkill[]>;
    /**
     * Evict least recently used skills if over capacity
     */
    private _checkAndEvict;
    /**
     * Store arbitrary metadata
     */
    setMeta(key: string, value: unknown): Promise<void>;
    /**
     * Get metadata
     */
    getMeta<T>(key: string): Promise<T | null>;
}
export declare function getDefaultStorage(): SkillStorage;
//# sourceMappingURL=storage.d.ts.map