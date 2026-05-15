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

import type {
  ParsedSkill,
  RegistryEvent,
  RegistryEventCallback,
  SkillSearchOptions,
  SkillSearchResult,
  SkillLoadResult,
} from './types';

export class SkillRegistry {
  private skills: Map<string, ParsedSkill> = new Map();
  private listeners: Set<RegistryEventCallback> = new Set();
  private searchIndex: SearchIndex | null = null;
  
  constructor() {
    // Lazy initialization of search index
  }
  
  // ==========================================================================
  // Core CRUD Operations
  // ==========================================================================
  
  /**
   * Add a skill to the registry
   */
  add(skill: ParsedSkill): SkillLoadResult {
    const existing = this.skills.get(skill.name);
    const isUpdate = !!existing;
    
    // Preserve original loadedAt if this is an update
    if (isUpdate && existing.loadedAt) {
      skill.loadedAt = existing.loadedAt;
    } else {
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
  remove(name: string): boolean {
    const skill = this.skills.get(name);
    if (!skill) return false;
    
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
  get(name: string): ParsedSkill | undefined {
    return this.skills.get(name);
  }
  
  /**
   * Check if a skill exists
   */
  has(name: string): boolean {
    return this.skills.has(name);
  }
  
  /**
   * Enable a skill
   */
  enable(name: string): boolean {
    const skill = this.skills.get(name);
    if (!skill || skill.enabled) return false;
    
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
  disable(name: string): boolean {
    const skill = this.skills.get(name);
    if (!skill || !skill.enabled) return false;
    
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
  toggle(name: string): boolean {
    const skill = this.skills.get(name);
    if (!skill) return false;
    
    if (skill.enabled) {
      this.disable(name);
    } else {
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
  getAll(): ParsedSkill[] {
    return Array.from(this.skills.values());
  }
  
  /**
   * Get all enabled skills
   */
  getEnabled(): ParsedSkill[] {
    return this.getAll().filter(s => s.enabled);
  }
  
  /**
   * Get skills by tag
   */
  getByTag(tag: string): ParsedSkill[] {
    return this.getAll().filter(s => s.tags.includes(tag));
  }
  
  /**
   * Get skill count
   */
  get count(): number {
    return this.skills.size;
  }
  
  /**
   * Get enabled skill count
   */
  get enabledCount(): number {
    return this.getEnabled().length;
  }
  
  // ==========================================================================
  // Search Operations
  // ==========================================================================
  
  /**
   * Search skills with flexible filtering and ranking
   */
  search(options: SkillSearchOptions = {}): SkillSearchResult[] {
    const {
      query,
      tags,
      os,
      enabledOnly = false,
      limit = 50,
      offset = 0,
    } = options;
    
    let results = this.getAll();
    
    // Filter by enabled state
    if (enabledOnly) {
      results = results.filter(s => s.enabled);
    }
    
    // Filter by tags
    if (tags && tags.length > 0) {
      results = results.filter(s =>
        tags.some(tag => s.tags.includes(tag))
      );
    }
    
    // Filter by OS
    if (os && os.length > 0) {
      results = results.filter(s => {
        const skillOs = s.frontmatter.os || s.frontmatter.metadata?.openclaw?.os;
        if (!skillOs || skillOs.length === 0) return true;
        return skillOs.some(s => os.includes(s));
      });
    }
    
    // Text search with scoring
    let searchResults: SkillSearchResult[];
    if (query && query.trim()) {
      searchResults = this.textSearch(results, query.trim());
    } else {
      searchResults = results.map(skill => ({
        skill,
        score: 1,
        matchedFields: [] as ('name' | 'description' | 'tags' | 'content')[],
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
  quickSearch(query: string, limit = 10): string[] {
    return this.search({ query, limit }).map(r => r.skill.name);
  }
  
  // ==========================================================================
  // Event System
  // ==========================================================================
  
  /**
   * Subscribe to registry events
   */
  on(callback: RegistryEventCallback): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
  
  /**
   * Emit an event to all listeners
   */
  private emit(event: RegistryEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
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
  export(): string {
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
  import(json: string): { loaded: number; errors: string[] } {
    const errors: string[] = [];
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
          
          const skill: ParsedSkill = {
            ...skillData,
            enabled: skillData.enabled ?? true,
            loadedAt: skillData.loadedAt || Date.now(),
          };
          
          this.add(skill);
          loaded++;
        } catch (err) {
          errors.push(`Failed to import skill ${skillData.name}: ${err}`);
        }
      }
    } catch (err) {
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
  private invalidateSearchIndex(): void {
    this.searchIndex = null;
  }
  
  /**
   * Get or create the search index
   */
  private getSearchIndex(): SearchIndex {
    if (!this.searchIndex) {
      this.searchIndex = new SearchIndex(this.getAll());
    }
    return this.searchIndex;
  }
  
  /**
   * Text search with relevance scoring
   */
  private textSearch(skills: ParsedSkill[], query: string): SkillSearchResult[] {
    const index = this.getSearchIndex();
    return index.search(skills, query);
  }
}

// ============================================================================
// Search Index - Simple inverted index for fast text search
// ============================================================================

class SearchIndex {
  private nameIndex: Map<string, Set<string>> = new Map();
  private descIndex: Map<string, Set<string>> = new Map();
  private tagIndex: Map<string, Set<string>> = new Map();
  private contentIndex: Map<string, Set<string>> = new Map();
  
  constructor(skills: ParsedSkill[]) {
    for (const skill of skills) {
      this.indexSkill(skill);
    }
  }
  
  private indexSkill(skill: ParsedSkill): void {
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
  
  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .split(/[\s\-_/]+/)
      .filter(token => token.length >= 2);
  }
  
  private addToIndex(index: Map<string, Set<string>>, token: string, skillName: string): void {
    if (!index.has(token)) {
      index.set(token, new Set());
    }
    index.get(token)!.add(skillName);
  }
  
  search(skills: ParsedSkill[], query: string): SkillSearchResult[] {
    const queryTokens = this.tokenize(query);
    const scores = new Map<string, { score: number; matchedFields: Set<string> }>();
    
    for (const token of queryTokens) {
      // Check each index
      this.scoreToken(this.nameIndex, token, skills, scores, 'name', 10);
      this.scoreToken(this.descIndex, token, skills, scores, 'description', 5);
      this.scoreToken(this.tagIndex, token, skills, scores, 'tags', 8);
      this.scoreToken(this.contentIndex, token, skills, scores, 'content', 1);
    }
    
    // Convert to results
    const results: SkillSearchResult[] = [];
    for (const skill of skills) {
      const entry = scores.get(skill.name);
      if (entry) {
        results.push({
          skill,
          score: entry.score,
          matchedFields: Array.from(entry.matchedFields) as SkillSearchResult['matchedFields'],
        });
      }
    }
    
    return results;
  }
  
  private scoreToken(
    index: Map<string, Set<string>>,
    token: string,
    skills: ParsedSkill[],
    scores: Map<string, { score: number; matchedFields: Set<string> }>,
    field: string,
    weight: number
  ): void {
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
  
  private addScore(
    skillName: string,
    scores: Map<string, { score: number; matchedFields: Set<string> }>,
    delta: number,
    field: string
  ): void {
    if (!scores.has(skillName)) {
      scores.set(skillName, { score: 0, matchedFields: new Set() });
    }
    const entry = scores.get(skillName)!;
    entry.score += delta;
    entry.matchedFields.add(field);
  }
}
