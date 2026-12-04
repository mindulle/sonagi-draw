const ASSET_HUB_HOST = 'assets.sonagi.space'

/** Route legacy Asset Hub image URLs through Draw's authenticated same-origin proxy. */
export function toAssetHubProxyUrl(imageUrl: string): string {
	if (imageUrl.startsWith('/api/assets/image/')) return imageUrl
	try {
		const url = new URL(imageUrl, 'https://draw.sonagi.space')
		if (url.hostname !== ASSET_HUB_HOST) return imageUrl
		const match = /^\/api\/image\/([^/]+)\/(thumbnail|original)$/.exec(url.pathname)
		if (!match) return imageUrl
		const itemId = decodeURIComponent(match[1])
		if (!/^[a-zA-Z0-9-]{1,128}$/.test(itemId)) return imageUrl
		return `/api/assets/image/${encodeURIComponent(itemId)}/${match[2]}`
	} catch {
		return imageUrl
	}
}

export function assetHubImageUrl(itemId: string, type: 'thumbnail' | 'original' = 'original'): string {
	if (!/^[a-zA-Z0-9-]{1,128}$/.test(itemId)) return ''
	return `/api/assets/image/${encodeURIComponent(itemId)}/${type}`
}
