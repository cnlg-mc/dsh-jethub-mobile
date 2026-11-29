/**
 * EAC LLM 适配器（OpenAI 兼容中继，SSE 流式）。
 *
 * ⚠️ **运行时未验证**：没有真实上游凭据/中继，本适配器照搬 qiniu 的
 * OpenAI 兼容骨架（共享 `serializeMessages` / `consumeOpenAiSse` /
 * `registerAdapterIdempotent`），结构与类型完整但无法真机验证。
 *
 * 轮换语义：认证失败换号（不写限流标记）；限流/额度换号并写标记；
 * 形状错误不换号；已产出内容的流不重放。
 *
 * @module src/eac-llm.ts
 */
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import type { GenerateOptions, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm';
import type { Context } from '@deepseek-ai/cordis';
import { type EacProduct } from './eac-product.js';
import { type EacCredential } from './eac.js';
export interface EacSlot {
    id: string;
    credential: EacCredential;
}
export interface EacAdapterOptions {
    credentialRef?: unknown;
    slots: (modelId?: string) => Promise<readonly EacSlot[]>;
    accountPool?: unknown;
    product?: EacProduct;
    warn?: (message: string) => void;
    markLimited?: (slotId: string, modelId: string, resetAtMs: number) => Promise<void>;
    fetchImpl?: typeof fetch;
}
export interface EacCatalogEntry {
    id: string;
    name: string;
    contextWindow: number;
    supportsImage: boolean;
}
/** 清空目录缓存（单测隔离用）。 */
export declare function clearEacCatalogCache(): void;
/** 解析远端 `GET /models`（尽力而为，拿不到就回落兜底；运行时未验证）。 */
export declare function parseEacCatalog(body: unknown): readonly EacCatalogEntry[];
export declare class EacAdapter extends LlmAdapter {
    private readonly options;
    private readonly product;
    private readonly skeletonCatalog;
    private readonly fetchImpl;
    constructor(options: EacAdapterOptions);
    private loadCatalogEntries;
    private fallbackEntries;
    private toCatalogEntry;
    private catalog;
    providerInfo(provider: string): LlmProviderInfo;
    listModels(provider: string): Promise<readonly LlmModelInfo[]>;
    resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo>;
    prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<{
        model: LlmResolvedModelInfo;
        stream: (options: GenerateOptions) => AsyncIterable<StreamChunk>;
    }>;
    private resolveImageUrls;
    stream(options: GenerateOptions): AsyncIterable<StreamChunk>;
    private classify;
    private streamVia;
}
/** 在 `ctx.llm` 上注册 EAC 路由。 */
export declare function registerEacLlm(ctx: Context, options: EacAdapterOptions): EacAdapter;
//# sourceMappingURL=eac-llm.d.ts.map