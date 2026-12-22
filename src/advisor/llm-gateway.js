/**
 * Paper Accept — Multi-provider LLM API gateway.
 * Supports OpenAI-compatible APIs (OpenAI, DeepSeek, Qwen/DashScope, SiliconFlow,
 * Moonshot, Zhipu, OpenRouter, Ollama, custom), Anthropic Claude, and Google Gemini.
 */

import { safeFetch } from '../core/safe-fetch.js';

export class LlmGatewayError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'LlmGatewayError';
    this.details = details;
  }
}

export function normalizeOpenAiEndpoint(baseUrl) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) throw new LlmGatewayError('LLM API Base URL is empty.');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

export function normalizeAnthropicEndpoint(baseUrl) {
  const clean = String(baseUrl || 'https://api.anthropic.com/v1').trim().replace(/\/+$/, '');
  if (/\/messages$/i.test(clean)) return clean;
  return `${clean}/messages`;
}

export function normalizeGeminiEndpoint(baseUrl, model, apiKey) {
  const clean = String(baseUrl || 'https://generativelanguage.googleapis.com/v1beta').trim().replace(/\/+$/, '');
  const safeModel = String(model || 'gemini-2.5-flash').trim().replace(/^models\//, '');
  return `${clean}/models/${encodeURIComponent(safeModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
}

/**
 * Extracts valid JSON from an LLM text response even when wrapped in
 * markdown fences, DeepSeek/QwQ <think> blocks, or explanatory prose.
 */
export function extractStructuredJson(rawText) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  if (!cleaned) {
    throw new LlmGatewayError('Model returned an empty response.');
  }

  // 1) Try direct parse
  try {
    return JSON.parse(cleaned);
  } catch {
    // Continue to extraction heuristics
  }

  // 2) Try fenced JSON block
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // Continue
    }
  }

  // 3) Find outermost balanced JSON object or array
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  const start = firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)
    ? firstBrace
    : firstBracket;

  if (start >= 0) {
    const openChar = cleaned[start];
    const closeChar = openChar === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < cleaned.length; i += 1) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === openChar) {
        depth += 1;
      } else if (ch === closeChar) {
        depth -= 1;
        if (depth === 0) {
          const slice = cleaned.slice(start, i + 1);
          try {
            return JSON.parse(slice);
          } catch {
            // Try fixing trailing commas before } or ]
            const fixed = slice.replace(/,\s*([}\]])/g, '$1');
            return JSON.parse(fixed);
          }
        }
      }
    }
  }

  throw new LlmGatewayError('Could not parse structured JSON from LLM output.', {
    preview: cleaned.slice(0, 400),
  });
}

/**
 * Invokes the configured LLM profile with system + user messages.
 */
export async function callLlmChat({
  profile,
  apiKey,
  systemPrompt,
  userPrompt,
  expectJson = false,
  maxTokens = 3200,
  timeoutMs = 90000,
  fetchImpl = globalThis.fetch,
}) {
  if (!profile) {
    throw new LlmGatewayError('No active LLM profile configured.');
  }
  const protocol = profile.protocol || 'openai';
  const model = String(profile.model || '').trim();
  if (!model) {
    throw new LlmGatewayError('Model name is required in LLM profile.');
  }

  // Allow empty key only for localhost/Ollama endpoints
  const url = new URL(profile.baseUrl);
  const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) {
    throw new LlmGatewayError('Use HTTPS for remote AI providers.');
  }
  if (!apiKey && !isLocal) {
    throw new LlmGatewayError('API key is missing for the selected LLM profile.');
  }

  const temperature = Number.isFinite(Number(profile.temperature)) ? Number(profile.temperature) : 0.3;
  const startedAt = Date.now();

  if (protocol === 'anthropic') {
    const endpoint = normalizeAnthropicEndpoint(profile.baseUrl);
    const res = await safeFetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      timeoutMs,
      fetchImpl,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new LlmGatewayError(
        data?.error?.message || `Anthropic API returned HTTP ${res.status}`,
        { status: res.status, endpoint }
      );
    }

    const text = (data?.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    return {
      text,
      json: expectJson ? extractStructuredJson(text) : null,
      model: data?.model || model,
      usage: data?.usage || null,
      latencyMs: Date.now() - startedAt,
    };
  }

  if (protocol === 'gemini') {
    const endpoint = normalizeGeminiEndpoint(profile.baseUrl, model, apiKey);
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
        ...(expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    };
    const res = await safeFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs,
      fetchImpl,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new LlmGatewayError(
        data?.error?.message || `Gemini API returned HTTP ${res.status}`,
        { status: res.status }
      );
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('\n').trim();

    return {
      text,
      json: expectJson ? extractStructuredJson(text) : null,
      model,
      usage: data?.usageMetadata || null,
      latencyMs: Date.now() - startedAt,
    };
  }

  // Default: OpenAI-compatible Chat Completions
  const endpoint = normalizeOpenAiEndpoint(profile.baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const payload = {
    model,
    temperature,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  // Only pass response_format for providers known to accept json_object cleanly
  if (expectJson && !/reasoner|o1|o3/i.test(model) && /openai\.com|deepseek\.com|dashscope|siliconflow|openrouter/i.test(endpoint)) {
    payload.response_format = { type: 'json_object' };
  }

  const res = await safeFetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    timeoutMs,
    fetchImpl,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg = data?.error?.message || data?.message || `LLM API returned HTTP ${res.status}`;
    throw new LlmGatewayError(errMsg, { status: res.status, endpoint });
  }

  const choice = data?.choices?.[0];
  const rawContent = choice?.message?.content;
  const text = Array.isArray(rawContent)
    ? rawContent.map((part) => part?.text || '').join('\n').trim()
    : String(rawContent || '').trim();

  return {
    text,
    json: expectJson ? extractStructuredJson(text) : null,
    model: data?.model || model,
    usage: data?.usage || null,
    latencyMs: Date.now() - startedAt,
  };
}

/**
 * Verifies API connectivity, credentials, and model availability.
 */
export async function testLlmConnection(profile, apiKey, fetchImpl = globalThis.fetch) {
  const result = await callLlmChat({
    profile,
    apiKey,
    systemPrompt: 'You are a connectivity test assistant. Reply briefly.',
    userPrompt: 'Reply with OK and your model identifier in one short line.',
    expectJson: false,
    maxTokens: 64,
    timeoutMs: 25000,
    fetchImpl,
  });
  return {
    ok: true,
    model: result.model,
    latencyMs: result.latencyMs,
    replyPreview: result.text.slice(0, 120),
  };
}
