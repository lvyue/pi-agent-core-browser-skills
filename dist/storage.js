/**
 * SkillStorage - IndexedDB-based persistent storage with version management
 *
 * Features:
 * - Store skills in IndexedDB for offline access
 * - Version tracking per skill
 * - LRU eviction when cache size exceeds limit
 * - Automatic refresh when versions mismatch
 */
const DEFAULT_CONFIG = {
    dbName: 'pi-agent-skills',
    storeName: 'skills',
    maxSkills: 100,
    maxAgeMs: 24 * 60 * 60 * 1000, // 24 hours
    versionKey: '_storage_meta',
};
export class SkillStorage {
    constructor(config = {}) {
        this.db = null;
        this.initPromise = null;
        this.config = { ...DEFAULT_CONFIG, ...config };
    }
    // ==========================================================================
    // Initialization
    // ==========================================================================
    async init() {
        if (this.db)
            return;
        if (this.initPromise)
            return this.initPromise;
        this.initPromise = this._openDb();
        return this.initPromise;
    }
    _openDb() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.config.dbName, 1);
            request.onerror = () => reject(new Error(`Failed to open IndexedDB: ${request.error}`));
            request.onsuccess = () => {
                this.db = request.result;
                this.db.onerror = (e) => console.error('IndexedDB error:', e);
                resolve();
            };
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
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
    async store(skill, version) {
        await this.init();
        const db = this.db;
        const storedAt = Date.now();
        const entry = {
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
    async storeMany(skills, versions) {
        for (const skill of skills) {
            const version = versions?.get(skill.name);
            await this.store(skill, version);
        }
    }
    /**
     * Retrieve a skill by name
     */
    async get(name) {
        await this.init();
        const db = this.db;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(this.config.storeName, 'readwrite');
            const store = tx.objectStore(this.config.storeName);
            const request = store.get(name);
            request.onsuccess = () => {
                const entry = request.result;
                if (entry) {
                    // Update access stats
                    entry.lastAccessedAt = Date.now();
                    entry.accessCount++;
                    store.put(entry);
                    resolve(entry.skill);
                }
                else {
                    resolve(null);
                }
            };
            request.onerror = () => reject(request.error);
        });
    }
    /**
     * Check if a skill exists
     */
    async has(name) {
        const skill = await this.get(name);
        return skill !== null;
    }
    /**
     * Remove a skill
     */
    async remove(name) {
        await this.init();
        const db = this.db;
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
    async getAll() {
        await this.init();
        const db = this.db;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(this.config.storeName, 'readonly');
            const store = tx.objectStore(this.config.storeName);
            const request = store.getAll();
            request.onsuccess = () => {
                const entries = request.result;
                resolve(entries.map(e => e.skill));
            };
            request.onerror = () => reject(request.error);
        });
    }
    /**
     * Get all stored skills with metadata
     */
    async getAllWithMeta() {
        await this.init();
        const db = this.db;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(this.config.storeName, 'readonly');
            const store = tx.objectStore(this.config.storeName);
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    // ==========================================================================
    // Version Management
    // ==========================================================================
    /**
     * Get version for a skill
     */
    async getVersion(name) {
        await this.init();
        const db = this.db;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(this.config.storeName, 'readonly');
            const store = tx.objectStore(this.config.storeName);
            const request = store.get(name);
            request.onsuccess = () => {
                const entry = request.result;
                resolve(entry?.version || null);
            };
            request.onerror = () => reject(request.error);
        });
    }
    /**
     * Set version for a skill (useful for ETag/Last-Modified based versioning)
     */
    async setVersion(name, version) {
        await this.init();
        const db = this.db;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(this.config.storeName, 'readwrite');
            const store = tx.objectStore(this.config.storeName);
            const request = store.get(name);
            request.onsuccess = () => {
                const entry = request.result;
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
    async checkVersion(name, remoteVersion) {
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
    _generateVersion(skill) {
        const content = `${skill.name}:${skill.description}:${skill.content}:${skill.rawText}`;
        return this._hashString(content);
    }
    _hashString(str) {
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
    async getStats() {
        const entries = await this.getAllWithMeta();
        let oldestEntry = null;
        let newestEntry = null;
        let totalSize = 0;
        for (const entry of entries) {
            const stored = entry.storedAt;
            if (oldestEntry === null || stored < oldestEntry)
                oldestEntry = stored;
            if (newestEntry === null || stored > newestEntry)
                newestEntry = stored;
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
    async clear() {
        await this.init();
        const db = this.db;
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
    async getStaleSkills() {
        const cutoff = Date.now() - this.config.maxAgeMs;
        const entries = await this.getAllWithMeta();
        return entries
            .filter(e => e.storedAt < cutoff)
            .map(e => e.skill);
    }
    /**
     * Evict least recently used skills if over capacity
     */
    async _checkAndEvict(store) {
        const countReq = store.count();
        const count = await new Promise((resolve, reject) => {
            countReq.onsuccess = () => resolve(countReq.result);
            countReq.onerror = () => reject(countReq.error);
        });
        if (count < this.config.maxSkills)
            return;
        // Get LRU entries
        const entries = await new Promise((resolve, reject) => {
            const tx = store.transaction;
            const index = store.index('lastAccessedAt');
            const request = index.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        // Sort by lastAccessedAt and remove oldest
        entries.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
        const toRemove = count - this.config.maxSkills + 10; // Remove extra to avoid frequent evictions
        for (let i = 0; i < toRemove && i < entries.length; i++) {
            await new Promise((resolve, reject) => {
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
    async setMeta(key, value) {
        await this.init();
        const db = this.db;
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
    async getMeta(key) {
        await this.init();
        const db = this.db;
        return new Promise((resolve, reject) => {
            const tx = db.transaction('metadata', 'readonly');
            const store = tx.objectStore('metadata');
            const request = store.get(key);
            request.onsuccess = () => {
                const result = request.result;
                resolve(result?.value || null);
            };
            request.onerror = () => reject(request.error);
        });
    }
}
// ============================================================================
// Factory
// ============================================================================
let defaultStorage = null;
export function getDefaultStorage() {
    if (!defaultStorage) {
        defaultStorage = new SkillStorage();
    }
    return defaultStorage;
}
//# sourceMappingURL=storage.js.map