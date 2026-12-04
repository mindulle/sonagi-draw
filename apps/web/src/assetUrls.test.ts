import { describe, expect, it } from 'vitest'
import { assetHubImageUrl, toAssetHubProxyUrl } from './assetUrls'

describe('Asset Hub image proxy URLs', () => {
	it('rewrites legacy Asset Hub image links and strips query tokens', () => {
		expect(toAssetHubProxyUrl('https://assets.sonagi.space/api/image/ABC-123/original?token=old-secret'))
			.toBe('/api/assets/image/ABC-123/original')
	})

	it('leaves unrelated and malformed URLs unchanged', () => {
		expect(toAssetHubProxyUrl('https://cdn.sonagi.space/references/a.png')).toBe('https://cdn.sonagi.space/references/a.png')
		expect(toAssetHubProxyUrl('https://assets.sonagi.space/api/items')).toBe('https://assets.sonagi.space/api/items')
		expect(toAssetHubProxyUrl('https://assets.sonagi.space/api/image/a%2Fb/original')).toBe('https://assets.sonagi.space/api/image/a%2Fb/original')
	})

	it('builds same-origin image paths only for valid item identifiers', () => {
		expect(assetHubImageUrl('A-1', 'thumbnail')).toBe('/api/assets/image/A-1/thumbnail')
		expect(assetHubImageUrl('../outside')).toBe('')
	})
})
