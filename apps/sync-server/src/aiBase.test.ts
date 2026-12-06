import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { resolveAiApiBase, DEFAULT_AI_API_BASE } from './aiBase'

describe('AI API base resolution', () => {
	it('defaults to the public OpenAI endpoint with no local proxy fallback', () => {
		expect(DEFAULT_AI_API_BASE).toBe('https://api.openai.com/v1')
		expect(resolveAiApiBase({})).toBe('https://api.openai.com/v1')
	})

	it('prefers OPENAI_API_BASE, then AI_API_BASE', () => {
		expect(resolveAiApiBase({ OPENAI_API_BASE: 'https://a.example/v1', AI_API_BASE: 'https://b.example/v1' })).toBe(
			'https://a.example/v1'
		)
		expect(resolveAiApiBase({ AI_API_BASE: 'https://b.example/v1' })).toBe('https://b.example/v1')
	})

	it('ignores blank configuration instead of resolving to an empty URL', () => {
		expect(resolveAiApiBase({ OPENAI_API_BASE: '   ', AI_API_BASE: '' })).toBe('https://api.openai.com/v1')
	})

	it('keeps source files free of :38107 and CLIProxyAPI references', () => {
		const offenders: string[] = []
		for (const file of readdirSync(__dirname)) {
			if (!file.endsWith('.ts')) continue
			if (file.endsWith('.test.ts')) continue
			const content = readFileSync(join(__dirname, file), 'utf-8')
			if (/:38107\b/i.test(content) || /cliproxy/i.test(content) || /(?:^|[^a-z])cli_proxy/i.test(content)) {
				offenders.push(file)
			}
		}
		expect(offenders).toEqual([])
	})
})
