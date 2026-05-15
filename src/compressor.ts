/**
 * Context Compressor for pi-agent-core
 * 
 * Provides context window management via compression/summarization
 * when conversations exceed token limits.
 */

// Minimal AgentMessage type (compatible with pi-agent-core)
interface TextContent {
  type: 'text';
  text: string;
}

interface ImageContent {
  type: 'image';
  image: { url: string } | { base64: string; mimeType: string };
}

interface AgentMessageContent {
  role: 'user' | 'assistant' | 'system' | 'toolResult' | 'custom';
  content: string | TextContent[] | ImageContent[] | (TextContent | ImageContent)[];
  timestamp?: number;
  name?: string;
  toolCallId?: string;
}

type AgentMessage = {
  role: 'system';
  content: string | TextContent[];
  timestamp?: number;
} | {
  role: 'user';
  content: string | TextContent[] | ImageContent[] | (TextContent | ImageContent)[];
  timestamp?: number;
  name?: string;
} | {
  role: 'assistant';
  content: (TextContent | { type: 'toolCall'; id: string; name: string; input: Record<string, unknown> })[];
  timestamp?: number;
  stopReason?: string;
} | {
  role: 'toolResult';
  content: TextContent[];
  toolCallId?: string;
  timestamp?: number;
};

// Types
export interface CompressionOptions {
  /** Target tokens after compression (default: 80% of maxTokens) */
  targetTokens?: number;
  /** Max context window tokens (default: 100000) */
  maxTokens?: number;
  /** Trigger compression when context exceeds this % of maxTokens (default: 0.85) */
  triggerThreshold?: number;
  /** Token estimator function */
  estimateTokens?: (text: string) => number;
  /** Summarizer function (optional, uses extraction if not provided) */
  summarize?: (text: string, maxTokens: number) => string | Promise<string>;
}

export interface CompressionResult {
  compressed: boolean;
  originalTokens: number;
  compressedTokens: number;
  messagesKept: number;
  messagesCompressed: number;
  strategy: CompressionStrategy;
}

export type CompressionStrategy = 
  | 'none'           // No compression needed
  | 'prune_oldest'   // Remove oldest messages
  | 'prune_system'   // Compact system prompt
  | 'summarize'      // Summarize middle messages
  | 'hybrid';        // Combination of strategies

interface MessageWithTokens {
  message: AgentMessage;
  tokens: number;
  isEssential: boolean;
}

// Default token estimator (rough: ~4 chars per token for English)
function defaultTokenEstimator(text: string): number {
  return Math.ceil(text.length / 4);
}

// Extract text content from a message
function extractMessageText(msg: AgentMessage): string {
  if (!('content' in msg)) return '';
  
  const content = msg.content;
  if (typeof content === 'string') return content;
  
  if (Array.isArray(content)) {
    return content
      .filter(c => c.type === 'text')
      .map(c => c.type === 'text' ? c.text : '')
      .join('\n');
  }
  
  return '';
}

// Message importance scoring
function isEssentialMessage(msg: AgentMessage): boolean {
  const role = msg.role;
  
  // System messages are essential but can be compressed
  if (role === 'system') return true;
  
  // First N messages are important for context
  // (checked by position in the array, handled externally)
  
  // Tool results are generally compressible
  if (role === 'toolResult') return false;
  
  // User messages with images/attachments are harder to compress
  if (role === 'user') {
    const content = msg.content;
    if (Array.isArray(content)) {
      const hasImages = content.some(c => c.type === 'image');
      if (hasImages) return true;
    }
  }
  
  return false;
}

// Calculate tokens for a message
function calcMessageTokens(msg: AgentMessage, estimator: (text: string) => number): number {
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
export class ContextCompressor {
  private options: Required<CompressionOptions>;
  private compressionHistory: CompressionResult[] = [];
  
  constructor(options: CompressionOptions = {}) {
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
  needsCompression(messages: AgentMessage[]): boolean {
    const totalTokens = this.countTokens(messages);
    return totalTokens > this.options.maxTokens * this.options.triggerThreshold;
  }
  
  /**
   * Count total tokens in messages
   */
  countTokens(messages: AgentMessage[]): number {
    return messages.reduce((sum, msg) => sum + calcMessageTokens(msg, this.options.estimateTokens), 0);
  }
  
  /**
   * Compress messages to fit within target tokens
   */
  async compress(messages: AgentMessage[]): Promise<{ messages: AgentMessage[]; result: CompressionResult }> {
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
    let strategyUsed: CompressionStrategy = 'none';
    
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
    
    const result: CompressionResult = {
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
  private analyzeMessages(messages: AgentMessage[]): MessageWithTokens[] {
    return messages.map((message, index) => ({
      message,
      tokens: calcMessageTokens(message, this.options.estimateTokens),
      isEssential: this.isEssential(message, index, messages.length),
    }));
  }
  
  /**
   * Determine if a message is essential
   */
  private isEssential(msg: AgentMessage, index: number, total: number): boolean {
    // First message is usually system, keep it
    if (index === 0) return true;
    
    // Last few messages are recent context, keep them
    if (index >= total - 3) return true;
    
    // System messages are essential but can be compressed
    if (msg.role === 'system') return true;
    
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
  private pruneNonEssential(
    messages: AgentMessage[],
    analyzed: MessageWithTokens[],
    target: number
  ): AgentMessage[] {
    const result: AgentMessage[] = [];
    let currentTokens = 0;
    
    // Keep first (system) and last few messages
    const keepFromEnd = 3;
    const endMessages = messages.slice(-keepFromEnd);
    const endTokens = this.countTokens(endMessages);
    
    // Add system message first
    if (messages[0]) {
      result.push(messages[0]);
      currentTokens += analyzed[0].tokens;
    }
    
    // Add middle messages that fit, prioritizing essential ones
    const middleMessages = analyzed.slice(1, -keepFromEnd);
    const middleOriginal = messages.slice(1, -keepFromEnd);
    
    // Sort by importance (essential first, then by position)
    const sorted = middleMessages
      .map((m, i) => ({ ...m, originalIndex: i }))
      .sort((a, b) => {
        if (a.isEssential !== b.isEssential) return a.isEssential ? -1 : 1;
        return a.originalIndex - b.originalIndex;
      });
    
    for (const item of sorted) {
      const tokens = item.tokens;
      if (currentTokens + tokens + endTokens <= target) {
        result.push(item.message);
        currentTokens += tokens;
      } else {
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
  private compactToolResults(messages: AgentMessage[], target: number): AgentMessage[] {
    const result: AgentMessage[] = [];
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
          } as AgentMessage);
          currentTokens += compactTokens;
        }
        // Skip if even compact version doesn't fit
      } else {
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
  private async summarizeMiddle(
    messages: AgentMessage[],
    target: number
  ): Promise<AgentMessage[] | null> {
    if (!this.options.summarize || messages.length < 5) return null;
    
    // Keep system and last few messages
    const systemMsg = messages[0];
    const endMessages = messages.slice(-3);
    const middleMessages = messages.slice(1, -3);
    
    if (middleMessages.length === 0) return null;
    
    // Combine middle messages into a summary
    const middleText = middleMessages
      .map((m, i) => `[${m.role}]: ${extractMessageText(m)}`)
      .join('\n\n');
    
    const availableTokens = target - this.countTokens([systemMsg, ...endMessages]);
    const summary = await this.options.summarize(middleText, Math.floor(availableTokens * 0.5));
    
    const summaryMessage: AgentMessage = {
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
  private aggressivePrune(messages: AgentMessage[], target: number): AgentMessage[] {
    // Keep only system and last 2 messages
    const systemMsg = messages[0];
    const recentMessages = messages.slice(-2);
    
    const result: AgentMessage[] = [systemMsg];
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
  createTransformContext(): (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]> {
    return async (messages: AgentMessage[], signal?: AbortSignal) => {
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
  getHistory(): CompressionResult[] {
    return [...this.compressionHistory];
  }
  
  /**
   * Reset compression history
   */
  resetHistory(): void {
    this.compressionHistory = [];
  }
  
  /**
   * Update options
   */
  setOptions(options: Partial<CompressionOptions>): void {
    this.options = { ...this.options, ...options };
  }
}

/**
 * Simple built-in summarizer using extraction (no LLM needed)
 */
export function extractiveSummarize(text: string, maxTokens: number): string {
  // Split into sentences
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 20);
  
  if (sentences.length === 0) return text.slice(0, maxTokens * 4);
  
  // Score sentences by position (first/last are important) and length
  const scored = sentences.map((s, i) => ({
    text: s.trim(),
    score: (i < 2 ? 2 : i >= sentences.length - 2 ? 1.5 : 1) * Math.min(s.length / 100, 2),
  }));
  
  // Select highest scoring sentences until we hit target
  const sorted = scored.sort((a, b) => b.score - a.score);
  const result: string[] = [];
  let currentLength = 0;
  
  for (const s of sorted) {
    const tokens = Math.ceil(s.text.length / 4);
    if (currentLength + tokens <= maxTokens) {
      result.push(s.text);
      currentLength += tokens;
    }
    if (currentLength >= maxTokens * 0.8) break;
  }
  
  // Restore original order
  const ordered = result
    .map(text => scored.find(s => s.text === text))
    .filter(Boolean)
    .map(s => s!.text);
  
  return ordered.join('. ') + (ordered.length > 0 ? '.' : '');
}

/**
 * Create a context compressor with default settings
 */
export function createContextCompressor(options?: CompressionOptions): ContextCompressor {
  return new ContextCompressor(options);
}
