import fastify from 'fastify'
import { describe, expect, it, vi } from 'vitest'
import { registerAssetProxy } from './assetProxy'

describe('Asset Hub server-side proxy', () => {
	it('returns unavailable when the server credential is missing', async () => {
		const app = fastify()
		await registerAssetProxy(app, { apiKey: '' })
		const response = await app.inject('/api/assets/items?search=poster')
		expect(response.statusCode).toBe(503)
		expect(response.json()).toEqual({ error: 'asset_proxy_not_configured' })
		await app.close()
	})

	it('forwards only bounded search parameters with the server-side key', async () => {
		const app = fastify()
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
			new Response('{"total":1,"items":[]}', { headers: { 'content-type': 'application/json' } }),
		)
		await registerAssetProxy(app, {
			baseUrl: 'https://assets.test',
			apiKey: 'server-only-key',
			fetchImpl,
		})

		const response = await app.inject(
			'/api/assets/items?search=poster&limit=10&offset=2&token=must-not-forward',
		)
		expect(response.statusCode).toBe(200)
		expect(response.json()).toEqual({ total: 1, items: [] })
		const [input, init] = fetchImpl.mock.calls[0]
		expect(String(input)).toBe('https://assets.test/api/items?search=poster&limit=10&offset=2')
		expect(new Headers(init?.headers).get('x-api-key')).toBe('server-only-key')
		expect(String(input)).not.toContain('must-not-forward')
		await app.close()
	})

	it('streams image content through the authenticated upstream request', async () => {
		const app = fastify()
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
			new Response(Buffer.from('image-bytes'), {
				headers: { 'content-type': 'image/png', 'content-disposition': 'inline; filename="asset.png"' },
			}),
		)
		await registerAssetProxy(app, {
			baseUrl: 'https://assets.test',
			apiKey: 'server-only-key',
			fetchImpl,
		})

		const response = await app.inject('/api/assets/image/ABC-123/original')
		expect(response.statusCode).toBe(200)
		expect(response.body).toBe('image-bytes')
		expect(response.headers['content-type']).toContain('image/png')
		expect(response.headers['cache-control']).toBe('private, no-store')
		expect(String(fetchImpl.mock.calls[0][0])).toBe('https://assets.test/api/image/ABC-123/original')
		await app.close()
	})

	it('relays SSE without buffering and forwards only the room id', async () => {
		const app = fastify()
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
			new Response('data: {"ping":true}\n\n', {
				headers: { 'content-type': 'text/event-stream; charset=utf-8' },
			}),
		)
		await registerAssetProxy(app, {
			baseUrl: 'https://assets.test',
			apiKey: 'server-only-key',
			fetchImpl,
		})

		const response = await app.inject('/api/assets/canvas-stream?room_id=team-1&token=must-not-forward')
		expect(response.statusCode).toBe(200)
		expect(response.body).toBe('data: {"ping":true}\n\n')
		expect(response.headers['content-type']).toContain('text/event-stream')
		expect(response.headers['x-accel-buffering']).toBe('no')
		expect(String(fetchImpl.mock.calls[0][0])).toBe('https://assets.test/canvas-stream?room_id=team-1')
		expect(new Headers(fetchImpl.mock.calls[0][1]?.headers).get('x-api-key')).toBe('server-only-key')
		await app.close()
	})

	it('rejects malformed item IDs and image types before contacting Asset Hub', async () => {
		const app = fastify()
		const fetchImpl = vi.fn()
		await registerAssetProxy(app, {
			apiKey: 'server-only-key',
			fetchImpl: fetchImpl as typeof fetch,
		})
		const response = await app.inject('/api/assets/image/%2E%2E%2Fsecret/not-an-image-type')
		expect(response.statusCode).toBe(400)
		expect(fetchImpl).not.toHaveBeenCalled()
		await app.close()
	})
})
