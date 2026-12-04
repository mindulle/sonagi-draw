import { Readable } from 'node:stream'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

type AssetProxyOptions = {
	baseUrl?: string
	apiKey?: string
	fetchImpl?: typeof fetch
}

type SearchQuery = {
	search?: string
	limit?: string
	offset?: string
}

type ImageParams = {
	itemId: string
	type: 'thumbnail' | 'original'
}

const DEFAULT_ASSET_HUB_URL = 'https://assets.sonagi.space'
const UPSTREAM_TIMEOUT_MS = 15_000

function getConfig(options: AssetProxyOptions) {
	return {
		baseUrl: (options.baseUrl || process.env.ASSETS_API_URL || DEFAULT_ASSET_HUB_URL).replace(/\/$/, ''),
		apiKey: options.apiKey ?? process.env.ASSETS_API_KEY ?? '',
		fetchImpl: options.fetchImpl ?? fetch,
	}
}

function unavailable(reply: FastifyReply) {
	return reply.code(503).send({ error: 'asset_proxy_not_configured' })
}

function upstreamFailure(reply: FastifyReply) {
	return reply.code(502).send({ error: 'asset_hub_unavailable' })
}

function forwardHeader(reply: FastifyReply, response: Response, name: string) {
	const value = response.headers.get(name)
	if (value) reply.header(name, value)
}

async function sendBufferedResponse(reply: FastifyReply, response: Response) {
	forwardHeader(reply, response, 'content-type')
	return reply.code(response.status).send(await response.text())
}

function validItemId(value: string): boolean {
	return /^[a-zA-Z0-9-]{1,128}$/.test(value)
}

export async function registerAssetProxy(app: FastifyInstance, options: AssetProxyOptions = {}) {
	app.get('/api/assets/items', async (request: FastifyRequest<{ Querystring: SearchQuery }>, reply) => {
		const { baseUrl, apiKey, fetchImpl } = getConfig(options)
		if (!apiKey) return unavailable(reply)

		const query = request.query || {}
		const url = new URL('/api/items', baseUrl)
		if (typeof query.search === 'string') url.searchParams.set('search', query.search.slice(0, 200))
		if (typeof query.limit === 'string' && /^\d{1,3}$/.test(query.limit)) url.searchParams.set('limit', query.limit)
		if (typeof query.offset === 'string' && /^\d{1,8}$/.test(query.offset)) url.searchParams.set('offset', query.offset)

		try {
			const response = await fetchImpl(url, {
				headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
				signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
			})
			return sendBufferedResponse(reply, response)
		} catch {
			return upstreamFailure(reply)
		}
	})

	app.get('/api/assets/image/:itemId/:type', async (request: FastifyRequest<{ Params: ImageParams }>, reply) => {
		const { itemId, type } = request.params
		if (!validItemId(itemId) || !['thumbnail', 'original'].includes(type)) {
			return reply.code(400).send({ error: 'invalid_asset_image_path' })
		}

		const { baseUrl, apiKey, fetchImpl } = getConfig(options)
		if (!apiKey) return unavailable(reply)

		const url = `${baseUrl}/api/image/${encodeURIComponent(itemId)}/${type}`
		const controller = new AbortController()
		const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)
		reply.raw.once('close', () => controller.abort())
		try {
			const response = await fetchImpl(url, {
				headers: { 'X-Api-Key': apiKey },
				signal: controller.signal,
			})
			clearTimeout(timeout)
			if (controller.signal.aborted || reply.raw.destroyed) return
			forwardHeader(reply, response, 'content-type')
			forwardHeader(reply, response, 'content-disposition')
			reply.header('Cache-Control', 'private, no-store')
			if (!response.ok || !response.body) {
				return reply.code(response.status).send(await response.text())
			}
			const imageStream = Readable.fromWeb(response.body as never)
			imageStream.once('error', () => reply.raw.destroy())
			return reply.code(response.status).send(imageStream)
		} catch {
			clearTimeout(timeout)
			if (reply.raw.destroyed) return
			return upstreamFailure(reply)
		}
	})

	app.get('/api/assets/canvas-stream', async (request, reply) => {
		const { baseUrl, apiKey, fetchImpl } = getConfig(options)
		if (!apiKey) return unavailable(reply)

		const url = new URL('/canvas-stream', baseUrl)
		const query = request.query as Record<string, unknown> | undefined
		const roomId = typeof query?.room_id === 'string' ? query.room_id.slice(0, 128) : 'default'
		url.searchParams.set('room_id', roomId)
		const controller = new AbortController()
		reply.raw.once('close', () => controller.abort())

		try {
			const response = await fetchImpl(url, {
				headers: { 'X-Api-Key': apiKey, Accept: 'text/event-stream' },
				signal: controller.signal,
			})
			if (!response.ok || !response.body) {
				return reply.code(response.status).send(await response.text())
			}

			reply.hijack()
			reply.raw.writeHead(response.status, {
				'Content-Type': response.headers.get('content-type') || 'text/event-stream; charset=utf-8',
				'Cache-Control': 'no-cache, no-transform',
				'X-Accel-Buffering': 'no',
				Connection: 'keep-alive',
			})
			const eventStream = Readable.fromWeb(response.body as never)
			eventStream.once('error', () => reply.raw.destroy())
			reply.raw.once('close', () => eventStream.destroy())
			eventStream.pipe(reply.raw)
		} catch {
			if (reply.raw.destroyed) return
			return upstreamFailure(reply)
		}
	})
}
