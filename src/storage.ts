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
  maxAgeMs: number;  // Max age before refresh suggested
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

const DEFAULT_CONFIG: StorageConfig = {
  dbName: 'pi-agent-skills',
  storeName: 'skills',
  maxSkills: 100,
  maxAgeMs: 24 * 60 * 60 * 1000, // 24 hours
  versionKey: '_storage_meta',
};

export class SkillStorage {
  private db: IDBDatabase | null = null;
  private config: StorageConfig;
  private initPromise: Promise<void> | null = null;

  constructor(config: Partial<StorageConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // ==========================================================================
  // Initialization
  // ==========================================================================

  async init(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this._openDb();
    return this.initPromise;
  }

  private _openDb(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.config.dbName, 1);

      request.onerror = () => reject(new Error(`Failed to open IndexedDB: ${request.error}`));

      request.onsuccess = () => {
        this.db = request.result;
        this.db.onerror = (e) => console.error('IndexedDB error:', e);
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        
        // Skills store
        if (!db.objectStoreNames.contains(this.config.storeName)) {
          const store = db.createObjectStore(this.config.storeName, { keyPath: 'skill.name' });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
          store.createIndex('storedAt', 'storedAt', { unique: false });
        }

        // Metadata store for version tracking
        if (!db.objectStoreNames.contains('metadata')) {
          db.createObjectStore('metadata', { keyPath: 'key' });
        }
      };
    });
  }

  // ==========================================================================
  // Core Operations
  // ==========================================================================

  /**
   * Store a skill with version info
   */
  async store(skill: ParsedSkill, version?: string): Promise<void> {
    await this.init();
    const db = this.db!;
    const storedAt = Date.now();

    const entry: StoredSkill = {
      skill,
      version: version || this._generateVersion(skill),
      storedAt,
      lastAccessedAt: storedAt,
      accessCount: 0,
      source: skill.source || '',
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readwrite');
      const store = tx.objectStore(this.config.storeName);

      // Check if we need to evict old entries
      this._checkAndEvict(store).then(() => {
        const request = store.put(entry);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    });
  }

  /**
   * Store multiple skills
   */
  async storeMany(skills: ParsedSkill[], versions?: Map<string, string>): Promise<void> {
    for (const skill of skills) {
      const version = versions?.get(skill.name);
      await this.store(skill, version);
    }
  }

  /**
   * Retrieve a skill by name
   */
  async get(name: string): Promise<ParsedSkill | null> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readwrite');
      const store = tx.objectStore(this.config.storeName);
      const request = store.get(name);

      request.onsuccess = () => {
        const entry = request.result as StoredSkill | undefined;
        if (entry) {
          // Update access stats
          entry.lastAccessedAt = Date.now();
          entry.accessCount++;
          store.put(entry);
          resolve(entry.skill);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Check if a skill exists
   */
  async has(name: string): Promise<boolean> {
    const skill = await this.get(name);
    return skill !== null;
  }

  /**
   * Remove a skill
   */
  async remove(name: string): Promise<boolean> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readwrite');
      const store = tx.objectStore(this.config.storeName);
      const request = store.delete(name);
      
      request.onsuccess = () => resolve(request.result !== undefined);
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Get all stored skills
   */
  async getAll(): Promise<ParsedSkill[]> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readonly');
      const store = tx.objectStore(this.config.storeName);
      const request = store.getAll();

      request.onsuccess = () => {
        const entries = request.result as StoredSkill[];
        resolve(entries.map(e => e.skill));
      };
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Get all stored skills with metadata
   */
  async getAllWithMeta(): Promise<StoredSkill[]> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readonly');
      const store = tx.objectStore(this.config.storeName);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result as StoredSkill[]);
      request.onerror = () => reject(request.error);
    });
  }

  // ==========================================================================
  // Version Management
  // ==========================================================================

  /**
   * Get version for a skill
   */
  async getVersion(name: string): Promise<string | null> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readonly');
      const store = tx.objectStore(this.config.storeName);
      const request = store.get(name);

      request.onsuccess = () => {
        const entry = request.result as StoredSkill | undefined;
        resolve(entry?.version || null);
      };
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Set version for a skill (useful for ETag/Last-Modified based versioning)
   */
  async setVersion(name: string, version: string): Promise<void> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readwrite');
      const store = tx.objectStore(this.config.storeName);
      const request = store.get(name);

      request.onsuccess = () => {
        const entry = request.result as StoredSkill | undefined;
        if (entry) {
          entry.version = version;
          store.put(entry);
        }
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Check if local version matches remote
   */
  async checkVersion(name: string, remoteVersion: string): Promise<VersionCheckResult> {
    const localVersion = await this.getVersion(name);
    
    return {
      upToDate: localVersion === remoteVersion,
      localVersion: localVersion || undefined,
      remoteVersion,
      needsRefresh: localVersion !== remoteVersion,
    };
  }

  /**
   * Generate version based on skill content hash
   */
  private _generateVersion(skill: ParsedSkill): string {
    const content = `${skill.name}:${skill.description}:${skill.content}:${skill.rawText}`;
    return this._hashString(content);
  }

  private _hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(16);
  }

  // ==========================================================================
  // Cache Management
  // ==========================================================================

  /**
   * Get storage statistics
   */
  async getStats(): Promise<StorageStats> {
    const entries = await this.getAllWithMeta();
    
    let oldestEntry: number | null = null;
    let newestEntry: number | null = null;
    let totalSize = 0;

    for (const entry of entries) {
      const stored = entry.storedAt;
      if (oldestEntry === null || stored < oldestEntry) oldestEntry = stored;
      if (newestEntry === null || stored > newestEntry) newestEntry = stored;
      totalSize += new Blob([JSON.stringify(entry)]).size;
    }

    return {
      totalSkills: entries.length,
      oldestEntry,
      newestEntry,
      totalSizeBytes: totalSize,
    };
  }

  /**
   * Clear all stored skills
   */
  async clear(): Promise<void> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.config.storeName, 'readwrite');
      const store = tx.objectStore(this.config.storeName);
      const request = store.clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Get skills that need refresh based on age
   */
  async getStaleSkills(): Promise<ParsedSkill[]> {
    const cutoff = Date.now() - this.config.maxAgeMs;
    const entries = await this.getAllWithMeta();
    
    return entries
      .filter(e => e.storedAt < cutoff)
      .map(e => e.skill);
  }

  /**
   * Evict least recently used skills if over capacity
   */
  private async _checkAndEvict(store: IDBObjectStore): Promise<void> {
    const countReq = store.count();
    const count = await new Promise<number>((resolve, reject) => {
      countReq.onsuccess = () => resolve(countReq.result);
      countReq.onerror = () => reject(countReq.error);
    });

    if (count < this.config.maxSkills) return;

    // Get LRU entries
    const entries = await new Promise<StoredSkill[]>((resolve, reject) => {
      const tx = store.transaction as unknown as IDBTransaction;
      const index = store.index('lastAccessedAt');
      const request = index.getAll();

      request.onsuccess = () => resolve(request.result as StoredSkill[]);
      request.onerror = () => reject(request.error);
    });

    // Sort by lastAccessedAt and remove oldest
    entries.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    
    const toRemove = count - this.config.maxSkills + 10; // Remove extra to avoid frequent evictions
    for (let i = 0; i < toRemove && i < entries.length; i++) {
      await new Promise<void>((resolve, reject) => {
        const delReq = store.delete(entries[i].skill.name);
        delReq.onsuccess = () => resolve();
        delReq.onerror = () => reject(delReq.error);
      });
    }
  }

  // ==========================================================================
  // Metadata Operations
  // ==========================================================================

  /**
   * Store arbitrary metadata
   */
  async setMeta(key: string, value: unknown): Promise<void> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction('metadata', 'readwrite');
      const store = tx.objectStore('metadata');
      const request = store.put({ key, value, updatedAt: Date.now() });

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Get metadata
   */
  async getMeta<T>(key: string): Promise<T | null> {
    await this.init();
    const db = this.db!;

    return new Promise((resolve, reject) => {
      const tx = db.transaction('metadata', 'readonly');
      const store = tx.objectStore('metadata');
      const request = store.get(key);

      request.onsuccess = () => {
        const result = request.result as { key: string; value: T } | undefined;
        resolve(result?.value || null);
      };
      request.onerror = () => reject(request.error);
    });
  }
}

// ============================================================================
// Factory
// ============================================================================

let defaultStorage: SkillStorage | null = null;

export function getDefaultStorage(): SkillStorage {
  if (!defaultStorage) {
    defaultStorage = new SkillStorage();
  }
  return defaultStorage;
}
