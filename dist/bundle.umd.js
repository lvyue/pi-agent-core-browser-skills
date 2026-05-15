(function (global, factory) {
    typeof exports === 'object' && typeof module !== 'undefined' ? factory(exports) :
    typeof define === 'function' && define.amd ? define(['exports'], factory) :
    (global = typeof globalThis !== 'undefined' ? globalThis : global || self, factory(global.SkillSystem = {}));
})(this, (function (exports) { 'use strict';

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
    class SkillRegistry {
        constructor() {
            this.skills = new Map();
            this.listeners = new Set();
            this.searchIndex = null;
            // Lazy initialization of search index
        }
        // ==========================================================================
        // Core CRUD Operations
        // ==========================================================================
        /**
         * Add a skill to the registry
         */
        add(skill) {
            const existing = this.skills.get(skill.name);
            const isUpdate = !!existing;
            // Preserve original loadedAt if this is an update
            if (isUpdate && existing.loadedAt) {
                skill.loadedAt = existing.loadedAt;
            }
            else {
                skill.loadedAt = Date.now();
            }
            skill.lastRefreshed = Date.now();
            this.skills.set(skill.name, skill);
            this.invalidateSearchIndex();
            this.emit({
                type: isUpdate ? 'skill_updated' : 'skill_added',
                skillName: skill.name,
                skill,
            });
            return { success: true, skill };
        }
        /**
         * Remove a skill from the registry
         */
        remove(name) {
            const skill = this.skills.get(name);
            if (!skill)
                return false;
            this.skills.delete(name);
            this.invalidateSearchIndex();
            this.emit({
                type: 'skill_removed',
                skillName: name,
                skill,
            });
            return true;
        }
        /**
         * Get a skill by name
         */
        get(name) {
            return this.skills.get(name);
        }
        /**
         * Check if a skill exists
         */
        has(name) {
            return this.skills.has(name);
        }
        /**
         * Enable a skill
         */
        enable(name) {
            const skill = this.skills.get(name);
            if (!skill || skill.enabled)
                return false;
            skill.enabled = true;
            this.emit({
                type: 'skill_enabled',
                skillName: name,
                skill,
            });
            return true;
        }
        /**
         * Disable a skill
         */
        disable(name) {
            const skill = this.skills.get(name);
            if (!skill || !skill.enabled)
                return false;
            skill.enabled = false;
            this.emit({
                type: 'skill_disabled',
                skillName: name,
                skill,
            });
            return true;
        }
        /**
         * Toggle a skill's enabled state
         */
        toggle(name) {
            const skill = this.skills.get(name);
            if (!skill)
                return false;
            if (skill.enabled) {
                this.disable(name);
            }
            else {
                this.enable(name);
            }
            return skill.enabled;
        }
        // ==========================================================================
        // Query Operations
        // ==========================================================================
        /**
         * Get all skills
         */
        getAll() {
            return Array.from(this.skills.values());
        }
        /**
         * Get all enabled skills
         */
        getEnabled() {
            return this.getAll().filter(s => s.enabled);
        }
        /**
         * Get skills by tag
         */
        getByTag(tag) {
            return this.getAll().filter(s => s.tags.includes(tag));
        }
        /**
         * Get skill count
         */
        get count() {
            return this.skills.size;
        }
        /**
         * Get enabled skill count
         */
        get enabledCount() {
            return this.getEnabled().length;
        }
        // ==========================================================================
        // Search Operations
        // ==========================================================================
        /**
         * Search skills with flexible filtering and ranking
         */
        search(options = {}) {
            const { query, tags, os, enabledOnly = false, limit = 50, offset = 0, } = options;
            let results = this.getAll();
            // Filter by enabled state
            if (enabledOnly) {
                results = results.filter(s => s.enabled);
            }
            // Filter by tags
            if (tags && tags.length > 0) {
                results = results.filter(s => tags.some(tag => s.tags.includes(tag)));
            }
            // Filter by OS
            if (os && os.length > 0) {
                results = results.filter(s => {
                    const skillOs = s.frontmatter.os || s.frontmatter.metadata?.openclaw?.os;
                    if (!skillOs || skillOs.length === 0)
                        return true;
                    return skillOs.some(s => os.includes(s));
                });
            }
            // Text search with scoring
            let searchResults;
            if (query && query.trim()) {
                searchResults = this.textSearch(results, query.trim());
            }
            else {
                searchResults = results.map(skill => ({
                    skill,
                    score: 1,
                    matchedFields: [],
                }));
            }
            // Sort by score descending
            searchResults.sort((a, b) => b.score - a.score);
            // Apply pagination
            return searchResults.slice(offset, offset + limit);
        }
        /**
         * Quick search returning just skill names
         */
        quickSearch(query, limit = 10) {
            return this.search({ query, limit }).map(r => r.skill.name);
        }
        // ==========================================================================
        // Event System
        // ==========================================================================
        /**
         * Subscribe to registry events
         */
        on(callback) {
            this.listeners.add(callback);
            return () => this.listeners.delete(callback);
        }
        /**
         * Emit an event to all listeners
         */
        emit(event) {
            for (const listener of this.listeners) {
                try {
                    listener(event);
                }
                catch (err) {
                    console.error('Error in registry event listener:', err);
                }
            }
        }
        // ==========================================================================
        // Persistence
        // ==========================================================================
        /**
         * Export registry state for storage
         */
        export() {
            const data = {
                version: 1,
                exportedAt: Date.now(),
                skills: this.getAll().map(s => ({
                    ...s,
                    // Don't export runtime state
                    enabled: s.enabled,
                    loadedAt: s.loadedAt,
                    lastRefreshed: s.lastRefreshed,
                })),
            };
            return JSON.stringify(data);
        }
        /**
         * Import registry state from storage
         */
        import(json) {
            const errors = [];
            let loaded = 0;
            try {
                const data = JSON.parse(json);
                if (!data.skills || !Array.isArray(data.skills)) {
                    throw new Error('Invalid export format');
                }
                for (const skillData of data.skills) {
                    try {
                        // Validate required fields
                        if (!skillData.name || !skillData.rawText) {
                            errors.push(`Missing name or rawText for skill`);
                            continue;
                        }
                        const skill = {
                            ...skillData,
                            enabled: skillData.enabled ?? true,
                            loadedAt: skillData.loadedAt || Date.now(),
                        };
                        this.add(skill);
                        loaded++;
                    }
                    catch (err) {
                        errors.push(`Failed to import skill ${skillData.name}: ${err}`);
                    }
                }
            }
            catch (err) {
                throw new Error(`Failed to parse import data: ${err}`);
            }
            return { loaded, errors };
        }
        // ==========================================================================
        // Private Helpers
        // ==========================================================================
        /**
         * Invalidate and clear the search index
         */
        invalidateSearchIndex() {
            this.searchIndex = null;
        }
        /**
         * Get or create the search index
         */
        getSearchIndex() {
            if (!this.searchIndex) {
                this.searchIndex = new SearchIndex(this.getAll());
            }
            return this.searchIndex;
        }
        /**
         * Text search with relevance scoring
         */
        textSearch(skills, query) {
            const index = this.getSearchIndex();
            return index.search(skills, query);
        }
    }
    // ============================================================================
    // Search Index - Simple inverted index for fast text search
    // ============================================================================
    class SearchIndex {
        constructor(skills) {
            this.nameIndex = new Map();
            this.descIndex = new Map();
            this.tagIndex = new Map();
            this.contentIndex = new Map();
            for (const skill of skills) {
                this.indexSkill(skill);
            }
        }
        indexSkill(skill) {
            const name = skill.name;
            const desc = skill.description;
            const tags = skill.tags;
            const content = skill.content.slice(0, 1000); // Limit content indexing
            // Tokenize and index name
            this.tokenize(name).forEach(token => {
                this.addToIndex(this.nameIndex, token, name);
            });
            // Tokenize and index description
            this.tokenize(desc).forEach(token => {
                this.addToIndex(this.descIndex, token, name);
            });
            // Index tags directly
            tags.forEach(tag => {
                this.addToIndex(this.tagIndex, tag.toLowerCase(), name);
            });
            // Tokenize and index content
            this.tokenize(content).forEach(token => {
                this.addToIndex(this.contentIndex, token, name);
            });
        }
        tokenize(text) {
            return text
                .toLowerCase()
                .split(/[\s\-_/]+/)
                .filter(token => token.length >= 2);
        }
        addToIndex(index, token, skillName) {
            if (!index.has(token)) {
                index.set(token, new Set());
            }
            index.get(token).add(skillName);
        }
        search(skills, query) {
            const queryTokens = this.tokenize(query);
            const scores = new Map();
            for (const token of queryTokens) {
                // Check each index
                this.scoreToken(this.nameIndex, token, skills, scores, 'name', 10);
                this.scoreToken(this.descIndex, token, skills, scores, 'description', 5);
                this.scoreToken(this.tagIndex, token, skills, scores, 'tags', 8);
                this.scoreToken(this.contentIndex, token, skills, scores, 'content', 1);
            }
            // Convert to results
            const results = [];
            for (const skill of skills) {
                const entry = scores.get(skill.name);
                if (entry) {
                    results.push({
                        skill,
                        score: entry.score,
                        matchedFields: Array.from(entry.matchedFields),
                    });
                }
            }
            return results;
        }
        scoreToken(index, token, skills, scores, field, weight) {
            // Exact prefix match gets bonus
            const exactMatches = index.get(token);
            if (exactMatches) {
                for (const name of exactMatches) {
                    this.addScore(name, scores, weight * 2, field);
                }
            }
            // Fuzzy/substring match
            for (const [indexToken, skillNames] of index.entries()) {
                if (indexToken.includes(token) || token.includes(indexToken)) {
                    for (const name of skillNames) {
                        this.addScore(name, scores, weight, field);
                    }
                }
            }
        }
        addScore(skillName, scores, delta, field) {
            if (!scores.has(skillName)) {
                scores.set(skillName, { score: 0, matchedFields: new Set() });
            }
            const entry = scores.get(skillName);
            entry.score += delta;
            entry.matchedFields.add(field);
        }
    }

    /**
     * SkillParser - Parses SKILL.md frontmatter and content
     *
     * Supports:
     * - YAML frontmatter extraction
     * - Single-line frontmatter keys (AgentSkills spec compliant)
     * - Metadata JSON parsing (both openclaw and legacy clawdbot formats)
     */
    /**
     * Parse YAML frontmatter from SKILL.md text
     *
     * @example
     * ```markdown
     * ---
     * name: my-skill
     * description: A useful skill
     * ---
     * # Skill Content
     * ```
     */
    function parseFrontmatter(text) {
        const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
        if (!match) {
            // No frontmatter - try to extract name from first heading
            const firstLine = text.split('\n')[0];
            if (firstLine.startsWith('# ')) {
                return {
                    frontmatter: { name: firstLine.slice(2).trim().toLowerCase().replace(/\s+/g, '-') },
                    content: text
                };
            }
            return null;
        }
        const [, frontmatterText, content] = match;
        const frontmatter = parseYamlSimple(frontmatterText);
        return {
            frontmatter,
            content: content.trim()
        };
    }
    /**
     * Simple YAML parser for single-line keys (AgentSkills spec compliant)
     * Handles: key: value, key: "quoted value", key: [array, values]
     */
    function parseYamlSimple(text) {
        const result = {};
        const lines = text.split('\n');
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#'))
                continue;
            const colonIndex = trimmed.indexOf(':');
            if (colonIndex === -1)
                continue;
            const key = trimmed.slice(0, colonIndex).trim();
            let value = trimmed.slice(colonIndex + 1).trim();
            // Handle empty value
            if (value === '') {
                result[key] = true;
                continue;
            }
            // Remove trailing comma for consistency
            if (typeof value === 'string' && value.endsWith(',')) {
                value = value.slice(0, -1).trim();
            }
            // Parse quoted strings
            if (typeof value === 'string') {
                if ((value.startsWith('"') && value.endsWith('"')) ||
                    (value.startsWith("'") && value.endsWith("'"))) {
                    value = value.slice(1, -1);
                }
                // Parse inline JSON objects/arrays
                else if (value.startsWith('{') || value.startsWith('[')) {
                    try {
                        value = JSON.parse(value);
                    }
                    catch {
                        // Keep as string if JSON parse fails
                    }
                }
                // Parse boolean
                else if (value === 'true')
                    value = true;
                else if (value === 'false')
                    value = false;
                // Parse numbers
                else if (!isNaN(Number(value)) && value !== '') {
                    value = Number(value);
                }
            }
            result[key] = value;
        }
        return result;
    }
    /**
     * Parse metadata JSON from frontmatter, supporting both openclaw and legacy clawdbot formats
     */
    function parseMetadata(raw) {
        if (!raw || typeof raw !== 'object')
            return undefined;
        const obj = raw;
        // New openclaw format
        if (obj.openclaw && typeof obj.openclaw === 'object') {
            const oc = obj.openclaw;
            return {
                openclaw: {
                    always: oc.always,
                    os: oc.os,
                    requires: oc.requires,
                    primaryEnv: oc.primaryEnv,
                    homepage: oc.homepage,
                    emoji: oc.emoji,
                    install: oc.install,
                }
            };
        }
        // Legacy clawdbot format - convert to openclaw
        if (obj.clawdbot && typeof obj.clawdbot === 'object') {
            const legacy = obj.clawdbot;
            return {
                openclaw: {
                    requires: {
                        bins: legacy.bins,
                        env: legacy.env,
                        config: legacy.config,
                    }
                }
            };
        }
        return undefined;
    }
    /**
     * Extract tags from various frontmatter fields
     */
    function extractTags(frontmatter) {
        const tags = [];
        // From os field
        if (frontmatter.os) {
            tags.push(...frontmatter.os);
        }
        // From metadata.openclaw.os
        if (frontmatter.metadata?.openclaw?.os) {
            tags.push(...frontmatter.metadata.openclaw.os);
        }
        // From metadata.openclaw.requires
        if (frontmatter.metadata?.openclaw?.requires) {
            const req = frontmatter.metadata.openclaw.requires;
            if (req.bins)
                tags.push(...req.bins.map(b => `bin:${b}`));
            if (req.env)
                tags.push(...req.env.map(e => `env:${e}`));
            if (req.config)
                tags.push(...req.config.map(c => `config:${c}`));
        }
        // Command dispatch indicates this is a tool-based skill
        if (frontmatter.commandDispatch === 'tool') {
            tags.push('command-tool');
        }
        // User invocable
        if (frontmatter.userInvocable !== false) {
            tags.push('user-invocable');
        }
        return [...new Set(tags)];
    }
    /**
     * Validate required frontmatter fields
     */
    function validateFrontmatter(frontmatter) {
        const errors = [];
        if (!frontmatter.name || typeof frontmatter.name !== 'string') {
            errors.push({ field: 'name', issue: 'Required and must be a string' });
        }
        else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name)) {
            errors.push({ field: 'name', issue: 'Must be lowercase with hyphens only (e.g., my-skill)' });
        }
        if (!frontmatter.description || typeof frontmatter.description !== 'string') {
            errors.push({ field: 'description', issue: 'Required and must be a string' });
        }
        return errors;
    }
    /**
     * Convert raw frontmatter to typed SkillFrontmatter
     */
    function normalizeFrontmatter(raw) {
        const frontmatter = {
            name: String(raw.name || ''),
            description: String(raw.description || ''),
        };
        if (typeof raw.homepage === 'string')
            frontmatter.homepage = raw.homepage;
        if (typeof raw.emoji === 'string')
            frontmatter.emoji = raw.emoji;
        if (Array.isArray(raw.os))
            frontmatter.os = raw.os;
        if (typeof raw.userInvocable === 'boolean')
            frontmatter.userInvocable = raw.userInvocable;
        if (typeof raw.disableModelInvocation === 'boolean')
            frontmatter.disableModelInvocation = raw.disableModelInvocation;
        if (raw.commandDispatch === 'tool')
            frontmatter.commandDispatch = 'tool';
        if (typeof raw.commandTool === 'string')
            frontmatter.commandTool = raw.commandTool;
        if (raw.commandArgMode === 'raw')
            frontmatter.commandArgMode = 'raw';
        if (raw.metadata) {
            frontmatter.metadata = parseMetadata(raw.metadata);
        }
        return frontmatter;
    }
    /**
     * Parse SKILL.md text into a ParsedSkill
     */
    function parseSkill(text, source) {
        const parsed = parseFrontmatter(text);
        if (!parsed) {
            throw new Error('Invalid SKILL.md format: no frontmatter or title found');
        }
        const errors = validateFrontmatter(parsed.frontmatter);
        if (errors.length > 0) {
            const issue = errors.map(e => `${e.field}: ${e.issue}`).join(', ');
            throw new Error(`Invalid SKILL.md frontmatter: ${issue}`);
        }
        const frontmatter = normalizeFrontmatter(parsed.frontmatter);
        const skill = {
            frontmatter,
            content: parsed.content,
            rawText: text,
            name: frontmatter.name,
            description: frontmatter.description,
            tags: extractTags(frontmatter),
            source,
            enabled: true,
            loadedAt: Date.now(),
        };
        return skill;
    }
    /**
     * Parse SKILL.md from a URL response
     */
    async function parseSkillFromResponse(response, source) {
        if (!response.ok) {
            throw new Error(`Failed to fetch skill from ${source}: ${response.status} ${response.statusText}`);
        }
        const text = await response.text();
        return parseSkill(text, source);
    }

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
    class SkillStorage {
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
                store.transaction;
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
    function getDefaultStorage() {
        if (!defaultStorage) {
            defaultStorage = new SkillStorage();
        }
        return defaultStorage;
    }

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
    const DEFAULT_CONCURRENCY = 3;
    const SKILL_FILE_NAME = 'SKILL.md';
    /**
     * SkillLoader - Handles remote skill fetching with IndexedDB persistence
     * and support for custom source locations
     */
    class SkillLoader {
        constructor(registry, options) {
            this.cache = new Map();
            this.fetchOptions = {};
            // Rate limiting
            this.pendingRequests = 0;
            // Version tracking (ETag/Last-Modified from HTTP headers)
            this.versionMap = new Map();
            // Custom sources configuration
            this.sources = { sources: [] };
            this.sourceUrls = new Map(); // name -> baseUrl
            this.sourceIndexes = new Map(); // name -> indexUrl
            this.registry = registry;
            this.maxConcurrent = options?.maxConcurrent || DEFAULT_CONCURRENCY;
            this.storage = options?.storage || getDefaultStorage();
            if (options?.sources) {
                this.configureSources(options.sources);
            }
        }
        /**
         * Set default fetch options for all requests
         */
        setFetchOptions(options) {
            this.fetchOptions = options;
        }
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
        configureSources(config) {
            this.sources = { sources: [...config.sources] };
            // Build URL lookup maps
            this.sourceUrls.clear();
            this.sourceIndexes.clear();
            for (const src of config.sources) {
                this.sourceUrls.set(src.name, src.baseUrl);
                if (src.indexUrl) {
                    this.sourceIndexes.set(src.name, src.indexUrl);
                }
            }
        }
        /**
         * Get configured sources
         */
        getSources() {
            return { ...this.sources };
        }
        /**
         * Resolve a skill source to a full URL
         *
         * Supports:
         * - Full URLs: 'https://example.com/skills/my-skill/SKILL.md'
         * - Source:name: 'clawhub:github' or 'internal:my-skill'
         * - Just name: 'github' (uses first configured source or throws if none)
         */
        resolveSkillUrl(skillOrUrl, sourceName) {
            // Already a full URL
            if (skillOrUrl.startsWith('http://') || skillOrUrl.startsWith('https://')) {
                return {
                    url: skillOrUrl,
                    name: this._extractSkillName(skillOrUrl) || skillOrUrl,
                };
            }
            // Source:name format
            if (skillOrUrl.includes(':')) {
                const [source, name] = skillOrUrl.split(':', 2);
                const baseUrl = this.sourceUrls.get(source);
                if (!baseUrl) {
                    throw new Error(`Unknown source: ${source}. Configure sources first with configureSources().`);
                }
                return {
                    url: `${baseUrl.replace(/\/$/, '')}/${name}/${SKILL_FILE_NAME}`,
                    name,
                };
            }
            // Just skill name - use specified source or first configured source
            let baseUrl;
            if (sourceName) {
                baseUrl = this.sourceUrls.get(sourceName);
            }
            else if (this.sourceUrls.size > 0) {
                // Use first configured source as default
                baseUrl = this.sourceUrls.values().next().value;
            }
            if (!baseUrl) {
                throw new Error('No sources configured. Call configureSources() first.');
            }
            return {
                url: `${baseUrl.replace(/\/$/, '')}/${skillOrUrl}/${SKILL_FILE_NAME}`,
                name: skillOrUrl,
            };
        }
        /**
         * Load a skill from a specific source
         *
         * @param skillName - Skill name (e.g., 'github')
         * @param source - Source name (e.g., 'clawhub', 'internal', 'local')
         */
        async loadFromSource(skillName, options) {
            const { url } = this.resolveSkillUrl(skillName, options?.source);
            return this.load({
                source: url,
                forceReload: options?.forceReload,
                headers: options?.headers,
            });
        }
        /**
         * Load multiple skills from a specific source
         */
        async loadManyFromSource(skillNames, options) {
            const urls = skillNames.map(name => this.resolveSkillUrl(name, options?.source).url);
            // Load each skill with forceReload if specified
            const results = [];
            for (let i = 0; i < urls.length; i++) {
                const result = await this.load({
                    source: urls[i],
                    forceReload: options?.forceReload,
                    headers: options?.headers,
                });
                results.push(result);
            }
            const loaded = [];
            const failed = [];
            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                const name = skillNames[i];
                if (result.success && result.skill) {
                    loaded.push(result.skill);
                }
                else {
                    failed.push({ name, error: result.error || 'Unknown error' });
                }
            }
            return { loaded, failed };
        }
        /**
         * Load a skill from multiple sources (first successful wins)
         */
        async loadWithFallback(skillName, sources, options) {
            const sourcesToTry = sources || Array.from(this.sourceUrls.keys());
            let lastError = '';
            for (const source of sourcesToTry) {
                const result = await this.loadFromSource(skillName, {
                    source,
                    forceReload: options?.forceReload,
                    headers: options?.headers,
                });
                if (result.success) {
                    return result;
                }
                lastError = result.error || 'Unknown error';
            }
            return { success: false, error: `All sources failed. Last error: ${lastError}` };
        }
        /**
         * Load a single skill from a URL (with IndexedDB caching)
         */
        async load(options) {
            const { source, baseUrl, forceReload = false, headers, credentials } = options;
            // Resolve URL if it's just a skill name
            let resolvedUrl;
            if (source.startsWith('http://') || source.startsWith('https://')) {
                resolvedUrl = source;
            }
            else if (source.includes(':') && !source.startsWith('http')) {
                // Handle source:name format
                resolvedUrl = this.resolveSkillUrl(source).url;
            }
            else if (baseUrl) {
                // Use provided baseUrl
                resolvedUrl = `${baseUrl.replace(/\/$/, '')}/${source}/${SKILL_FILE_NAME}`;
            }
            else {
                // Use first configured source or resolve
                resolvedUrl = this.resolveSkillUrl(source).url;
            }
            // Check memory cache first (unless force reload)
            if (!forceReload) {
                const cached = this.cache.get(resolvedUrl);
                if (cached && !this.isExpired(cached)) {
                    if (!this.registry.has(cached.skill.name)) {
                        this.registry.add(cached.skill);
                    }
                    return { success: true, skill: cached.skill };
                }
            }
            // Check IndexedDB storage
            const skillName = this._extractSkillName(resolvedUrl);
            if (!forceReload && skillName) {
                const stored = await this.storage.get(skillName);
                if (stored) {
                    // Check if we need to refresh based on version
                    const remoteVersion = this.versionMap.get(resolvedUrl);
                    if (remoteVersion) {
                        const versionCheck = await this.storage.checkVersion(skillName, remoteVersion);
                        if (versionCheck.upToDate) {
                            this.cache.set(resolvedUrl, { skill: stored, cachedAt: Date.now() });
                            if (!this.registry.has(stored.name)) {
                                this.registry.add(stored);
                            }
                            return { success: true, skill: stored };
                        }
                    }
                    else {
                        // No version mismatch, use stored version
                        this.cache.set(resolvedUrl, { skill: stored, cachedAt: Date.now() });
                        if (!this.registry.has(stored.name)) {
                            this.registry.add(stored);
                        }
                        return { success: true, skill: stored };
                    }
                }
            }
            // Check registry
            const existing = this.registry.get(resolvedUrl);
            if (existing && !forceReload) {
                return { success: true, skill: existing };
            }
            try {
                const response = await this.fetchWithLimit(resolvedUrl, {
                    headers,
                    credentials,
                });
                // Extract version from headers
                const etag = response.headers.get('ETag');
                const lastModified = response.headers.get('Last-Modified');
                const version = etag || lastModified || undefined;
                if (version) {
                    this.versionMap.set(resolvedUrl, version);
                }
                const skill = await parseSkillFromResponse(response, resolvedUrl);
                // Store in IndexedDB with version
                await this.storage.store(skill, version);
                this.cache.set(resolvedUrl, { skill, cachedAt: Date.now() });
                this.registry.add(skill);
                return { success: true, skill };
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return { success: false, error: message };
            }
        }
        /**
         * Load with version check - only fetches if remote version differs
         */
        async loadWithVersionCheck(options) {
            const { source, remoteVersion, forceReload = false, headers, credentials } = options;
            const skillName = this._extractSkillName(source);
            // Check local version against remote
            if (!forceReload && remoteVersion && skillName) {
                const versionCheck = await this.storage.checkVersion(skillName, remoteVersion);
                if (versionCheck.upToDate) {
                    const stored = await this.storage.get(skillName);
                    if (stored) {
                        this.registry.add(stored);
                        return { success: true, skill: stored, fromCache: true, versionChanged: false };
                    }
                }
            }
            const result = await this.load({ source, forceReload, headers, credentials });
            return { ...result, fromCache: false, versionChanged: true };
        }
        /**
         * Check version status for a skill
         */
        async checkVersion(skillName, remoteVersion) {
            return this.storage.checkVersion(skillName, remoteVersion);
        }
        /**
         * Get skills that need refresh
         */
        async getStaleSkills() {
            return this.storage.getStaleSkills();
        }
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
        async loadFromIndex(options) {
            const { indexUrl, skillNames, concurrency = this.maxConcurrent, headers, credentials, signal, } = options;
            // Fetch index
            let index;
            try {
                const response = await this.fetchWithLimit(indexUrl, {
                    headers,
                    credentials,
                });
                index = await response.json();
            }
            catch (error) {
                return {
                    loaded: [],
                    failed: [{ name: indexUrl, error: `Failed to fetch index: ${error}` }],
                };
            }
            // Filter to requested skills (or all if not specified)
            const toLoad = skillNames && skillNames.length > 0
                ? index.skills.filter(s => skillNames.includes(s.name))
                : index.skills;
            // Load concurrently with limit
            const results = await this.loadConcurrently(toLoad.map(entry => entry.url), { concurrency, headers, credentials, signal });
            const loaded = [];
            const failed = [];
            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                const entry = toLoad[i];
                if (result.success && result.skill) {
                    loaded.push(result.skill);
                }
                else {
                    failed.push({ name: entry.name, error: result.error || 'Unknown error' });
                }
            }
            return { loaded, failed, index };
        }
        /**
         * Load a skill by name from a specific source (deprecated: use loadFromSource)
         * @deprecated Use loadFromSource() instead
         */
        async loadFromClawHub(skillName, options) {
            if (!options?.baseUrl) {
                // Try to find a 'clawhub' source or use first available
                const clawhubUrl = this.sourceUrls.get('clawhub');
                if (clawhubUrl) {
                    options = { ...options, baseUrl: clawhubUrl };
                }
                else if (this.sourceUrls.size > 0) {
                    options = { ...options, baseUrl: this.sourceUrls.values().next().value };
                }
                else {
                    return { success: false, error: 'No sources configured. Call configureSources() first.' };
                }
            }
            const url = `${options.baseUrl}/${skillName}/${SKILL_FILE_NAME}`;
            return this.load({
                source: url,
                forceReload: options.forceReload,
                headers: options.headers,
            });
        }
        /**
         * Load multiple skills by name from a specific source
         * @deprecated Use loadManyFromSource() instead
         */
        async loadMultipleFromClawHub(skillNames, options) {
            let baseUrl = options?.baseUrl;
            if (!baseUrl) {
                const clawhubUrl = this.sourceUrls.get('clawhub');
                if (clawhubUrl) {
                    baseUrl = clawhubUrl;
                }
                else if (this.sourceUrls.size > 0) {
                    baseUrl = this.sourceUrls.values().next().value;
                }
                else {
                    return { loaded: [], failed: skillNames.map(n => ({ name: n, error: 'No sources configured' })) };
                }
            }
            const urls = skillNames.map(name => `${baseUrl}/${name}/${SKILL_FILE_NAME}`);
            const results = await this.loadConcurrently(urls, {
                concurrency: options?.concurrency,
                headers: options?.headers,
            });
            const loaded = [];
            const failed = [];
            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                const name = skillNames[i];
                if (result.success && result.skill) {
                    loaded.push(result.skill);
                }
                else {
                    failed.push({ name, error: result.error || 'Unknown error' });
                }
            }
            return { loaded, failed };
        }
        /**
         * Refresh all cached skills
         */
        async refreshAll(options) {
            const entries = Array.from(this.cache.entries());
            const results = await this.loadConcurrently(entries.map(([url]) => url), {
                concurrency: options?.concurrency,
                headers: options?.headers,
            });
            let refreshed = 0;
            let failed = 0;
            for (const result of results) {
                if (result.success)
                    refreshed++;
                else
                    failed++;
            }
            return { refreshed, failed };
        }
        /**
         * Clear the cache
         */
        clearCache() {
            this.cache.clear();
        }
        /**
         * Get cache status
         */
        getCacheStatus() {
            return Array.from(this.cache.entries()).map(([url, entry]) => ({
                url,
                cachedAt: entry.cachedAt,
                expired: this.isExpired(entry),
            }));
        }
        // ==========================================================================
        // Private Helpers
        // ==========================================================================
        /**
         * Fetch with concurrency limit
         */
        async fetchWithLimit(url, options) {
            // Wait if at concurrency limit
            while (this.pendingRequests >= this.maxConcurrent) {
                await this.delay(50);
            }
            this.pendingRequests++;
            try {
                const existingHeaders = this.fetchOptions.headers;
                const requestHeaders = options?.headers;
                const mergedHeaders = {
                    ...(existingHeaders || {}),
                    ...(requestHeaders || {}),
                };
                const response = await fetch(url, {
                    ...this.fetchOptions,
                    ...options,
                    headers: mergedHeaders,
                });
                if (!response.ok && response.status !== 304) {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
                return response;
            }
            finally {
                this.pendingRequests--;
            }
        }
        /**
         * Load multiple URLs concurrently
         */
        async loadConcurrently(urls, options) {
            const concurrency = options?.concurrency || this.maxConcurrent;
            const results = [];
            let active = 0;
            let urlIndex = 0;
            return new Promise((resolve) => {
                const processNext = () => {
                    while (active < concurrency && urlIndex < urls.length) {
                        const currentIndex = urlIndex++;
                        const url = urls[currentIndex];
                        if (options?.signal?.aborted) {
                            results[currentIndex] = { success: false, error: 'Aborted' };
                            processNext();
                            continue;
                        }
                        active++;
                        this.load({ source: url, headers: options?.headers, credentials: options?.credentials })
                            .then(result => {
                            results[currentIndex] = result;
                        })
                            .catch(error => {
                            results[currentIndex] = { success: false, error: String(error) };
                        })
                            .finally(() => {
                            active--;
                            processNext();
                        });
                    }
                    if (active === 0 && urlIndex >= urls.length) {
                        resolve(results);
                    }
                };
                processNext();
            });
        }
        /**
         * Check if a cache entry is expired (1 hour TTL)
         */
        isExpired(entry) {
            const TTL = 60 * 60 * 1000; // 1 hour
            return Date.now() - entry.cachedAt > TTL;
        }
        /**
         * Extract skill name from URL
         */
        _extractSkillName(url) {
            // Matches /skills/{name}/SKILL.md pattern
            const match = url.match(/\/skills\/([^/]+)\/SKILL\.md/);
            return match ? match[1] : null;
        }
        delay(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }
    }

    /**
     * SkillEngine - Integrates Skills with pi-agent-core tool system
     *
     * This module bridges the SKILL system with the agent runtime:
     * - Converts Skills to AgentTools
     * - Manages skill-to-tool mapping
     * - Handles skill invocation
     * - Integrates with the agent's tool execution pipeline
     */
    // ============================================================================
    // SkillEngine
    // ============================================================================
    class SkillEngine {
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
    function createSkillEngine(options) {
        const registry = options?.registry || new SkillRegistry();
        const loader = options?.loader || new SkillLoader(registry);
        return new SkillEngine(registry, loader);
    }

    /**
     * Context Compressor for pi-agent-core
     *
     * Provides context window management via compression/summarization
     * when conversations exceed token limits.
     */
    // Default token estimator (rough: ~4 chars per token for English)
    function defaultTokenEstimator(text) {
        return Math.ceil(text.length / 4);
    }
    // Extract text content from a message
    function extractMessageText(msg) {
        if (!('content' in msg))
            return '';
        const content = msg.content;
        if (typeof content === 'string')
            return content;
        if (Array.isArray(content)) {
            return content
                .filter(c => c.type === 'text')
                .map(c => c.type === 'text' ? c.text : '')
                .join('\n');
        }
        return '';
    }
    // Calculate tokens for a message
    function calcMessageTokens(msg, estimator) {
        if (msg.role === 'system') {
            return estimator(extractMessageText(msg));
        }
        if (msg.role === 'toolResult') {
            // Tool results are often verbose, estimate conservatively
            const text = extractMessageText(msg);
            return Math.ceil(text.length / 6); // More aggressive compression
        }
        return estimator(extractMessageText(msg));
    }
    /**
     * Context Compressor - Manages context window through compression strategies
     */
    class ContextCompressor {
        constructor(options = {}) {
            this.compressionHistory = [];
            this.options = {
                targetTokens: options.targetTokens ?? 80000,
                maxTokens: options.maxTokens ?? 100000,
                triggerThreshold: options.triggerThreshold ?? 0.85,
                estimateTokens: options.estimateTokens ?? defaultTokenEstimator,
                summarize: options.summarize ?? extractiveSummarize,
            };
        }
        /**
         * Check if compression is needed
         */
        needsCompression(messages) {
            const totalTokens = this.countTokens(messages);
            return totalTokens > this.options.maxTokens * this.options.triggerThreshold;
        }
        /**
         * Count total tokens in messages
         */
        countTokens(messages) {
            return messages.reduce((sum, msg) => sum + calcMessageTokens(msg, this.options.estimateTokens), 0);
        }
        /**
         * Compress messages to fit within target tokens
         */
        async compress(messages) {
            const originalTokens = this.countTokens(messages);
            const target = this.options.targetTokens;
            // No compression needed
            if (originalTokens <= target) {
                return {
                    messages,
                    result: {
                        compressed: false,
                        originalTokens,
                        compressedTokens: originalTokens,
                        messagesKept: messages.length,
                        messagesCompressed: 0,
                        strategy: 'none',
                    },
                };
            }
            // Analyze messages
            const analyzed = this.analyzeMessages(messages);
            const currentTokens = originalTokens;
            let compressedMessages = [...messages];
            let strategyUsed = 'none';
            // Strategy 1: If very long, try pruning oldest non-essential messages
            if (currentTokens > target && analyzed.some(m => !m.isEssential)) {
                compressedMessages = this.pruneNonEssential(compressedMessages, analyzed, target);
                strategyUsed = 'prune_oldest';
            }
            // Strategy 2: If still over, try compacting tool results
            if (this.countTokens(compressedMessages) > target) {
                compressedMessages = this.compactToolResults(compressedMessages, target);
                strategyUsed = 'hybrid';
            }
            // Strategy 3: If still over target, summarize middle messages
            if (this.countTokens(compressedMessages) > target) {
                const summarized = await this.summarizeMiddle(compressedMessages, target);
                if (summarized) {
                    compressedMessages = summarized;
                    strategyUsed = 'summarize';
                }
            }
            // Final fallback: aggressive pruning
            if (this.countTokens(compressedMessages) > target) {
                compressedMessages = this.aggressivePrune(compressedMessages, target);
                strategyUsed = 'hybrid';
            }
            const compressedTokens = this.countTokens(compressedMessages);
            const result = {
                compressed: true,
                originalTokens,
                compressedTokens,
                messagesKept: compressedMessages.length,
                messagesCompressed: messages.length - compressedMessages.length,
                strategy: strategyUsed,
            };
            this.compressionHistory.push(result);
            return { messages: compressedMessages, result };
        }
        /**
         * Analyze messages for compression planning
         */
        analyzeMessages(messages) {
            return messages.map((message, index) => ({
                message,
                tokens: calcMessageTokens(message, this.options.estimateTokens),
                isEssential: this.isEssential(message, index, messages.length),
            }));
        }
        /**
         * Determine if a message is essential
         */
        isEssential(msg, index, total) {
            // First message is usually system, keep it
            if (index === 0)
                return true;
            // Last few messages are recent context, keep them
            if (index >= total - 3)
                return true;
            // System messages are essential but can be compressed
            if (msg.role === 'system')
                return true;
            // User messages with rich content (images) are essential
            if (msg.role === 'user') {
                const content = msg.content;
                if (Array.isArray(content) && content.some(c => c.type === 'image')) {
                    return true;
                }
            }
            return false;
        }
        /**
         * Remove non-essential messages from the middle
         */
        pruneNonEssential(messages, analyzed, target) {
            const result = [];
            let currentTokens = 0;
            const endMessages = messages.slice(-3);
            const endTokens = this.countTokens(endMessages);
            // Add system message first
            if (messages[0]) {
                result.push(messages[0]);
                currentTokens += analyzed[0].tokens;
            }
            // Add middle messages that fit, prioritizing essential ones
            const middleMessages = analyzed.slice(1, -3);
            messages.slice(1, -3);
            // Sort by importance (essential first, then by position)
            const sorted = middleMessages
                .map((m, i) => ({ ...m, originalIndex: i }))
                .sort((a, b) => {
                if (a.isEssential !== b.isEssential)
                    return a.isEssential ? -1 : 1;
                return a.originalIndex - b.originalIndex;
            });
            for (const item of sorted) {
                const tokens = item.tokens;
                if (currentTokens + tokens + endTokens <= target) {
                    result.push(item.message);
                    currentTokens += tokens;
                }
                else {
                    break;
                }
            }
            // Add end messages
            result.push(...endMessages);
            return result;
        }
        /**
         * Compact tool result messages
         */
        compactToolResults(messages, target) {
            const result = [];
            let currentTokens = 0;
            for (const msg of messages) {
                if (msg.role === 'toolResult') {
                    const text = extractMessageText(msg);
                    // Replace verbose tool results with compact placeholder
                    const compactText = `[Tool output: ${text.slice(0, 100)}${text.length > 100 ? '...' : ''}]`;
                    const compactTokens = this.options.estimateTokens(compactText);
                    if (currentTokens + compactTokens <= target) {
                        result.push({
                            ...msg,
                            content: [{ type: 'text', text: compactText }],
                        });
                        currentTokens += compactTokens;
                    }
                    // Skip if even compact version doesn't fit
                }
                else {
                    const tokens = calcMessageTokens(msg, this.options.estimateTokens);
                    if (currentTokens + tokens <= target) {
                        result.push(msg);
                        currentTokens += tokens;
                    }
                }
            }
            return result;
        }
        /**
         * Summarize middle messages using the provided summarizer
         */
        async summarizeMiddle(messages, target) {
            if (!this.options.summarize || messages.length < 5)
                return null;
            // Keep system and last few messages
            const systemMsg = messages[0];
            const endMessages = messages.slice(-3);
            const middleMessages = messages.slice(1, -3);
            if (middleMessages.length === 0)
                return null;
            // Combine middle messages into a summary
            const middleText = middleMessages
                .map((m, i) => `[${m.role}]: ${extractMessageText(m)}`)
                .join('\n\n');
            const availableTokens = target - this.countTokens([systemMsg, ...endMessages]);
            const summary = await this.options.summarize(middleText, Math.floor(availableTokens * 0.5));
            const summaryMessage = {
                role: 'system',
                content: [
                    {
                        type: 'text',
                        text: `[Previous conversation summary]:\n${summary}`,
                    },
                ],
                timestamp: Date.now(),
            };
            return [systemMsg, summaryMessage, ...endMessages];
        }
        /**
         * Aggressive pruning as last resort
         */
        aggressivePrune(messages, target) {
            // Keep only system and last 2 messages
            const systemMsg = messages[0];
            const recentMessages = messages.slice(-2);
            const result = [systemMsg];
            let currentTokens = this.countTokens([systemMsg]);
            for (const msg of recentMessages) {
                const tokens = this.countTokens([msg]);
                if (currentTokens + tokens <= target) {
                    result.push(msg);
                    currentTokens += tokens;
                }
            }
            return result;
        }
        /**
         * Create a transformContext function for use with pi-agent-core
         */
        createTransformContext() {
            return async (messages, signal) => {
                // Check if compression is needed
                if (!this.needsCompression(messages)) {
                    return messages;
                }
                // Check for abort signal
                if (signal?.aborted) {
                    throw new Error('Compression aborted');
                }
                // Compress
                const { messages: compressed } = await this.compress(messages);
                return compressed;
            };
        }
        /**
         * Get compression history
         */
        getHistory() {
            return [...this.compressionHistory];
        }
        /**
         * Reset compression history
         */
        resetHistory() {
            this.compressionHistory = [];
        }
        /**
         * Update options
         */
        setOptions(options) {
            this.options = { ...this.options, ...options };
        }
    }
    /**
     * Simple built-in summarizer using extraction (no LLM needed)
     */
    function extractiveSummarize(text, maxTokens) {
        // Split into sentences
        const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 20);
        if (sentences.length === 0)
            return text.slice(0, maxTokens * 4);
        // Score sentences by position (first/last are important) and length
        const scored = sentences.map((s, i) => ({
            text: s.trim(),
            score: (i < 2 ? 2 : i >= sentences.length - 2 ? 1.5 : 1) * Math.min(s.length / 100, 2),
        }));
        // Select highest scoring sentences until we hit target
        const sorted = scored.sort((a, b) => b.score - a.score);
        const result = [];
        let currentLength = 0;
        for (const s of sorted) {
            const tokens = Math.ceil(s.text.length / 4);
            if (currentLength + tokens <= maxTokens) {
                result.push(s.text);
                currentLength += tokens;
            }
            if (currentLength >= maxTokens * 0.8)
                break;
        }
        // Restore original order
        const ordered = result
            .map(text => scored.find(s => s.text === text))
            .filter(Boolean)
            .map(s => s.text);
        return ordered.join('. ') + (ordered.length > 0 ? '.' : '');
    }
    /**
     * Create a context compressor with default settings
     */
    function createContextCompressor(options) {
        return new ContextCompressor(options);
    }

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
    /**
     * Create a complete skill system with all components wired up
     *
     * Note: No default sources are configured. Call configureSources() after creation
     * or pass sources in options.
     */
    function createSkillSystem(options) {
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
    const SkillDemo = { createSkillSystem };
    const VERSION = '1.0.0';

    exports.ContextCompressor = ContextCompressor;
    exports.SkillDemo = SkillDemo;
    exports.SkillEngine = SkillEngine;
    exports.SkillLoader = SkillLoader;
    exports.SkillRegistry = SkillRegistry;
    exports.SkillStorage = SkillStorage;
    exports.VERSION = VERSION;
    exports.createContextCompressor = createContextCompressor;
    exports.createSkillEngine = createSkillEngine;
    exports.createSkillSystem = createSkillSystem;
    exports.extractiveSummarize = extractiveSummarize;
    exports.getDefaultStorage = getDefaultStorage;
    exports.parseSkill = parseSkill;

}));
//# sourceMappingURL=bundle.umd.js.map
