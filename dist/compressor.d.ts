/**
 * Context Compressor for pi-agent-core
 *
 * Provides context window management via compression/summarization
 * when conversations exceed token limits.
 */
interface TextContent {
    type: 'text';
    text: string;
}
interface ImageContent {
    type: 'image';
    image: {
        url: string;
    } | {
        base64: string;
        mimeType: string;
    };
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
    content: (TextContent | {
        type: 'toolCall';
        id: string;
        name: string;
        input: Record<string, unknown>;
    })[];
    timestamp?: number;
    stopReason?: string;
} | {
    role: 'toolResult';
    content: TextContent[];
    toolCallId?: string;
    timestamp?: number;
};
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
export type CompressionStrategy = 'none' | 'prune_oldest' | 'prune_system' | 'summarize' | 'hybrid';
/**
 * Context Compressor - Manages context window through compression strategies
 */
export declare class ContextCompressor {
    private options;
    private compressionHistory;
    constructor(options?: CompressionOptions);
    /**
     * Check if compression is needed
     */
    needsCompression(messages: AgentMessage[]): boolean;
    /**
     * Count total tokens in messages
     */
    countTokens(messages: AgentMessage[]): number;
    /**
     * Compress messages to fit within target tokens
     */
    compress(messages: AgentMessage[]): Promise<{
        messages: AgentMessage[];
        result: CompressionResult;
    }>;
    /**
     * Analyze messages for compression planning
     */
    private analyzeMessages;
    /**
     * Determine if a message is essential
     */
    private isEssential;
    /**
     * Remove non-essential messages from the middle
     */
    private pruneNonEssential;
    /**
     * Compact tool result messages
     */
    private compactToolResults;
    /**
     * Summarize middle messages using the provided summarizer
     */
    private summarizeMiddle;
    /**
     * Aggressive pruning as last resort
     */
    private aggressivePrune;
    /**
     * Create a transformContext function for use with pi-agent-core
     */
    createTransformContext(): (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]>;
    /**
     * Get compression history
     */
    getHistory(): CompressionResult[];
    /**
     * Reset compression history
     */
    resetHistory(): void;
    /**
     * Update options
     */
    setOptions(options: Partial<CompressionOptions>): void;
}
/**
 * Simple built-in summarizer using extraction (no LLM needed)
 */
export declare function extractiveSummarize(text: string, maxTokens: number): string;
/**
 * Create a context compressor with default settings
 */
export declare function createContextCompressor(options?: CompressionOptions): ContextCompressor;
export {};
//# sourceMappingURL=compressor.d.ts.map