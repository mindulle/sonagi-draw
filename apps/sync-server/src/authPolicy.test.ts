import { describe, expect, it } from 'vitest'
import { isProtectedApiPath } from './authPolicy'

describe('Draw API auth path policy', () => {
	it('protects Asset Hub proxy paths, including the SSE route', () => {
		expect(isProtectedApiPath('/api/assets/items?search=tree')).toBe(true)
		expect(isProtectedApiPath('/api/assets/image/ABC-123/original')).toBe(true)
		expect(isProtectedApiPath('/api/assets/canvas-stream?room_id=default')).toBe(true)
	})

	it('keeps only the existing auth endpoints out of the API gate', () => {
		expect(isProtectedApiPath('/api/auth')).toBe(false)
		expect(isProtectedApiPath('/api/auth/status')).toBe(false)
		expect(isProtectedApiPath('/api/authentication')).toBe(true)
		expect(isProtectedApiPath('/api/items')).toBe(true)
	})
})
