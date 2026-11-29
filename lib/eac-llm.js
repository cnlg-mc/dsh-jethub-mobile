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
import { CONTEXT_WINDOW_EXCEEDED_CODE, LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm';
import { createModelCatalog } from './model-catalog.js';
import { EAC, EAC_FALLBACK_MODELS, classifyEacError, } from './eac-product.js';
import { eacChatUrl, eacHeaders, normalizeEacModelId } from './eac.js';
import { collectImages, consumeOpenAiSse, httpErrorCode, serializeMessages } from './openai-compat.js';
import { isAbortLike } from './aggregate-adapter.js';
import { registerAdapterIdempotent } from './llm-register-compat.js';
import { retryAfterMsFromResponse } from './retry-after.js';
const DEFAULT_CATALOG_TTL_MS = 300_000;
const catalogCache = new Map();
/** 清空目录缓存（单测隔离用）。 */
export function clearEacCatalogCache() {
    catalogCache.clear();
}
/** 解析远端 `GET /models`（尽力而为，拿不到就回落兜底；运行时未验证）。 */
export function parseEacCatalog(body) {
    if (typeof body !== 'object' || body === null)
        return [];
    const data = body.data;
    if (!Array.isArray(data))
        return [];
    const out = [];
    for (const raw of data) {
        if (typeof raw !== 'object' || raw === null)
            continue;
        const m = raw;
        if (typeof m.id !== 'string' || m.id === '')
            continue;
        const fallback = EAC_FALLBACK_MODELS.find((f) => f.id === m.id);
        const contextWindow = typeof m.context_length === 'number' && m.context_length > 0
            ? m.context_length
            : typeof m.context_window === 'number' && m.context_window > 0
                ? m.context_window
                : fallback?.contextWindow ?? 0;
        out.push({
            id: m.id,
            name: typeof m.name === 'string' && m.name !== '' ? m.name : m.id,
            contextWindow,
            supportsImage: fallback?.supportsImage ?? false,
        });
    }
    return out;
}
export class EacAdapter extends LlmAdapter {
    options;
    product;
    skeletonCatalog;
    fetchImpl;
    constructor(options) {
        super();
        this.options = options;
        this.product = options.product ?? EAC;
        this.fetchImpl = options.fetchImpl ?? fetch;
        this.skeletonCatalog = createModelCatalog(options.accountPool === undefined ? {} : { accountPool: options.accountPool }, {
            product: this.product,
            loadCatalog: () => this.loadCatalogEntries(),
            syncCatalog: () => this.fallbackEntries(),
            unknownModelInputModalities: () => ['text'],
        });
    }
    async loadCatalogEntries() {
        const entries = await this.catalog();
        return entries.map((m) => this.toCatalogEntry(m));
    }
    fallbackEntries() {
        return EAC_FALLBACK_MODELS.map((m) => this.toCatalogEntry(m));
    }
    toCatalogEntry(m) {
        const supportsImage = m.supportsImage === true;
        return {
            id: m.id,
            name: m.name,
            inputModalities: supportsImage ? ['text', 'image'] : ['text'],
            ...m.contextWindow > 0 ? { contextWindow: m.contextWindow } : {},
        };
    }
    async catalog() {
        const cached = catalogCache.get('default');
        if (cached !== undefined && Date.now() - cached.at < DEFAULT_CATALOG_TTL_MS)
            return cached.entries;
        const slots = await this.options.slots();
        if (slots.length === 0)
            return EAC_FALLBACK_MODELS;
        try {
            const response = await this.fetchImpl(`${this.product.baseUrl}${this.product.modelsPath}`, {
                headers: eacHeaders(slots[0].credential, 'application/json'),
                signal: AbortSignal.timeout(this.product.catalogTimeoutMs),
            });
            if (!response.ok)
                return EAC_FALLBACK_MODELS;
            const entries = parseEacCatalog(await response.json().catch(() => undefined));
            if (entries.length === 0)
                return EAC_FALLBACK_MODELS;
            catalogCache.set('default', { at: Date.now(), entries });
            return entries;
        }
        catch {
            return EAC_FALLBACK_MODELS;
        }
    }
    providerInfo(provider) {
        const id = typeof provider === 'string' && provider.length > 0 ? provider : this.product.id;
        return { id, name: this.product.displayName };
    }
    async listModels(provider) {
        return await this.skeletonCatalog.listModels(provider);
    }
    async resolveModel(provider, model, _signal) {
        const id = normalizeEacModelId(model);
        const entry = (await this.catalog()).find((m) => m.id === id);
        const resolved = {
            provider,
            id,
            name: entry?.name ?? id,
            inputModalities: entry?.supportsImage === true ? ['text', 'image'] : ['text'],
        };
        if ((entry?.contextWindow ?? 0) > 0)
            resolved.context = { contextWindow: entry.contextWindow };
        return resolved;
    }
    async prepareCall(provider, model, signal) {
        return { model: await this.resolveModel(provider, model, signal), stream: (o) => this.stream(o) };
    }
    async resolveImageUrls(messages) {
        const refs = new Map();
        for (const message of messages) {
            if (Array.isArray(message.content))
                collectImages(message.content, refs);
        }
        if (refs.size === 0)
            return undefined;
        const out = new Map();
        for (const [id, ref] of refs) {
            const dataUrl = typeof ref === 'object' && ref !== null && typeof ref.dataUrl === 'string'
                ? ref.dataUrl
                : undefined;
            if (dataUrl !== undefined)
                out.set(id, dataUrl);
        }
        return out.size > 0 ? out : undefined;
    }
    async *stream(options) {
        const slots = await this.options.slots(options.model);
        if (slots.length === 0) {
            throw new LlmError('eac: 没有可用账号。请在 Jet Hub 的 EAC 面板走设备码登录。', 'MISSING_CREDENTIAL');
        }
        const tried = new Set();
        for (;;) {
            const slot = slots.find((s) => !tried.has(s.id));
            if (slot === undefined)
                throw new LlmError('eac: 所有账号均不可用或受限', 'QUOTA_EXCEEDED');
            tried.add(slot.id);
            let delivered = false;
            try {
                for await (const chunk of this.streamVia(slot, options)) {
                    delivered = true;
                    yield chunk;
                }
                return;
            }
            catch (error) {
                if (delivered)
                    throw error;
                if (error instanceof LlmError && error.code === 'QUOTA_EXCEEDED')
                    throw error;
                if (isAbortLike(error, options.signal))
                    throw error;
                const info = this.classify(error);
                if (info.kind === 'invalid_request' || info.kind === 'context_window')
                    throw error;
                if (info.kind === 'auth') {
                    if (tried.size >= slots.length)
                        throw error;
                    continue;
                }
                if (info.kind === 'rate_limit' || info.kind === 'quota') {
                    const resetAtMs = Date.now() + 60_000;
                    await this.options.markLimited?.(slot.id, options.model, resetAtMs);
                }
                if (tried.size >= slots.length)
                    throw error;
            }
        }
    }
    classify(error) {
        const failure = (typeof error === 'object' && error !== null ? error : {});
        const status = typeof failure.failure?.status === 'number' ? failure.failure.status : 0;
        return classifyEacError(status, error instanceof Error ? error.message : String(error));
    }
    async *streamVia(slot, options) {
        const imageUrls = await this.resolveImageUrls(options.messages);
        const messages = serializeMessages(options.messages, imageUrls);
        const payload = {
            model: normalizeEacModelId(options.model),
            messages,
            stream: true,
        };
        if (options.system !== undefined && options.system.length > 0)
            payload.system = options.system;
        if (options.tools !== undefined)
            payload.tools = options.tools;
        if (options.temperature !== undefined)
            payload.temperature = options.temperature;
        if (options.maxTokens !== undefined)
            payload.max_tokens = options.maxTokens;
        if (options.reasoningEffort !== undefined)
            payload.reasoning_effort = String(options.reasoningEffort);
        const response = await this.fetchImpl(eacChatUrl(this.product), {
            method: 'POST',
            headers: eacHeaders(slot.credential, 'text/event-stream'),
            body: JSON.stringify(payload),
            ...options.signal === undefined ? {} : { signal: options.signal },
        });
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            const info = classifyEacError(response.status, text);
            const code = info.kind === 'quota'
                ? 'QUOTA_EXCEEDED'
                : info.kind === 'rate_limit'
                    ? 'RATE_LIMIT'
                    : info.kind === 'context_window'
                        ? CONTEXT_WINDOW_EXCEEDED_CODE
                        : info.kind === 'auth'
                            ? 'AUTH'
                            : httpErrorCode(response.status);
            throw new LlmError(`eac: HTTP ${response.status} — ${text.slice(0, 300)}`, code, {
                status: response.status,
                ...(() => {
                    const r = retryAfterMsFromResponse(response.headers);
                    return r === undefined ? {} : { providerRetryAfterMs: r };
                })(),
            });
        }
        yield* consumeOpenAiSse(response, options.signal !== undefined ? { signal: options.signal } : {}, {
            label: 'eac',
            firstTokenTimeoutMs: this.product.chatHeaderTimeoutMs,
            chunkTimeoutMs: this.product.chunkTimeoutMs,
        });
    }
}
/** 在 `ctx.llm` 上注册 EAC 路由。 */
export function registerEacLlm(ctx, options) {
    const product = options.product ?? EAC;
    const adapter = new EacAdapter(options);
    registerAdapterIdempotent(ctx.llm, [product.id], adapter, options.warn);
    return adapter;
}
//# sourceMappingURL=eac-llm.js.map