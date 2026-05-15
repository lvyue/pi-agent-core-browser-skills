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
import { parseSkillFromResponse } from './parser';
import { getDefaultStorage } from './storage';
const DEFAULT_CONCURRENCY = 3;
const SKILL_FILE_NAME = 'SKILL.md';
/**
 * SkillLoader - Handles remote skill fetching with IndexedDB persistence
 * and support for custom source locations
 */
export class SkillLoader {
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
//# sourceMappingURL=loader.js.map