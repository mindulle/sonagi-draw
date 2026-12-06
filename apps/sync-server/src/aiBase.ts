/**
 * Resolves the OpenAI-compatible API base URL for AI endpoints.
 *
 * Priority: OPENAI_API_BASE || AI_API_BASE || the official OpenAI endpoint.
 * There is intentionally no local proxy fallback: when nothing is configured
 * the caller talks to the standard public API (and existing callers fall back
 * to their heuristic/offline paths if the request fails).
 */
export const DEFAULT_AI_API_BASE = 'https://api.openai.com/v1'

export function resolveAiApiBase(env: NodeJS.ProcessEnv = process.env): string {
	const configured = env.OPENAI_API_BASE || env.AI_API_BASE
	return (configured && configured.trim()) || DEFAULT_AI_API_BASE
}
